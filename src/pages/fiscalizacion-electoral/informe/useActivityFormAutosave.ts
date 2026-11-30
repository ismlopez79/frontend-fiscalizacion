import { useCallback, useEffect, useRef, useState } from "react";
import { AxiosError } from "axios";
import { activityFormApi } from "@/api/fiscalizacionFasesApi";
import { getApiErrorCode, getApiErrorMessage } from "@/utils/apiError";
import type { AnswerValue, Answers, ActivityFormDto } from "@/types/fiscalizacionFases";

export type AutosaveState = "idle" | "saving" | "saved" | "error";

const DEBOUNCE_MS = 1500;
const MAX_WAIT_MS = 8000;
const RETRY_MS = 5000;

export interface AutosaveConflict {
  message: string;
  /** FORM_EDIT_CONFLICT (otro delegado guardo antes) o FORM_ALREADY_SUBMITTED (ya lo enviaron). */
  code?: string;
}

/**
 * Autoguardado del informe compartido. Reglas del backend:
 *  - cada PATCH lleva la foto COMPLETA de answers y la version que se tiene;
 *  - se espera la respuesta de un guardado antes de mandar el siguiente
 *    (un solo request en vuelo; los cambios que llegan mientras tanto se
 *    juntan en el proximo);
 *  - 409 FORM_EDIT_CONFLICT = otro delegado guardo antes: se detiene el
 *    autoguardado y se avisa para recargar. Nunca se reintenta en silencio,
 *    porque eso pisaria lo que escribio el otro.
 *  - 409 FORM_ALREADY_SUBMITTED = otro delegado ya lo envio: igual, se
 *    detiene y se recarga (queda de solo lectura).
 * Un error de red si se reintenta solo (no pisa a nadie: la version no cambio).
 *
 * Lo que la persona escribe nunca se reemplaza en silencio:
 *  - sync() solo aplica datos del servidor si no hay nada escrito sin
 *    confirmar (p. ej. una recarga en segundo plano que llega tarde);
 *  - ante un 409 por edicion simultanea se guardan los campos que cambio
 *    (unsavedEdits) para que decida si los recupera sobre la version nueva.
 */
/** Campos cuyo valor local difiere del ultimo confirmado por el servidor. */
function diffAnswers(local: Answers, base: Answers): Answers {
  const out: Answers = {};
  for (const key of Object.keys(local)) {
    if (JSON.stringify(local[key] ?? null) !== JSON.stringify(base[key] ?? null)) out[key] = local[key];
  }
  return out;
}

/**
 * Copia en el dispositivo de lo que no se pudo guardar (p. ej. la actividad
 * quedo trabada a mitad de escritura). Sobrevive a recargar o cerrar la
 * pantalla hasta que la persona lo recupere o lo descarte.
 */
const pendingKey = (activityId: number) => `jve:informe-pendiente:${activityId}`;

function readPending(activityId: number): Answers | null {
  try {
    const raw = window.localStorage.getItem(pendingKey(activityId));
    const parsed = raw ? (JSON.parse(raw) as Answers) : null;
    return parsed && typeof parsed === "object" && Object.keys(parsed).length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writePending(activityId: number, edits: Answers | null) {
  try {
    if (edits && Object.keys(edits).length > 0) window.localStorage.setItem(pendingKey(activityId), JSON.stringify(edits));
    else window.localStorage.removeItem(pendingKey(activityId));
  } catch {
    // Sin almacenamiento (modo privado, cuota): queda solo en memoria mientras la pantalla siga abierta.
  }
}

export function useActivityFormAutosave(activityId: number) {
  const [answers, setAnswers] = useState<Answers>({});
  /**
   * Lo que la persona escribio y no se pudo guardar por un 409 (otro delegado
   * guardo antes, la actividad quedo trabada, se cancelo...). Tambien se copia
   * al dispositivo para que no se pierda si sale de la pantalla.
   */
  const [unsavedEdits, setUnsavedEditsState] = useState<Answers | null>(() => readPending(activityId));
  const setUnsavedEdits = useCallback(
    (edits: Answers | null) => {
      setUnsavedEditsState(edits);
      writePending(activityId, edits);
    },
    [activityId]
  );
  const [state, setState] = useState<AutosaveState>("idle");
  const [conflict, setConflict] = useState<AutosaveConflict | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);

  const answersRef = useRef<Answers>({});
  /** Respuestas que el servidor tiene confirmadas (las cargadas o las del ultimo guardado exitoso). */
  const serverAnswersRef = useRef<Answers>({});
  const versionRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const conflictRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstChangeAtRef = useRef<number | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);

  const clearTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  /** Carga (o recarga) el estado del servidor: descarta cambios locales y reactiva el autoguardado. */
  const reset = useCallback((form: ActivityFormDto) => {
    clearTimer();
    firstChangeAtRef.current = null;
    dirtyRef.current = false;
    conflictRef.current = false;
    versionRef.current = form.version;
    answersRef.current = form.answers ?? {};
    serverAnswersRef.current = answersRef.current;
    setAnswers(form.answers ?? {});
    setConflict(null);
    setState("idle");
  }, []);

  /**
   * Datos del servidor que llegan por su cuenta (primera carga o recarga en
   * segundo plano). Si ya hay algo escrito sin confirmar, se ignoran: pisarian
   * lo que la persona esta escribiendo. Si el servidor tiene una version mas
   * nueva, el proximo guardado dara 409 y se maneja como conflicto.
   */
  const sync = useCallback(
    (form: ActivityFormDto) => {
      const hasLocalChanges = dirtyRef.current || !!inFlightRef.current || answersRef.current !== serverAnswersRef.current;
      if (versionRef.current !== null && hasLocalChanges) return;
      reset(form);
    },
    [reset]
  );

  const flush = useCallback(async (): Promise<void> => {
    if (conflictRef.current || versionRef.current === null) return;
    if (inFlightRef.current) {
      // Ya hay uno en vuelo: al terminar revisa dirtyRef y manda lo pendiente.
      return inFlightRef.current;
    }
    if (!dirtyRef.current) return;

    const run = (async () => {
      dirtyRef.current = false;
      const snapshot = answersRef.current;
      setState("saving");
      try {
        const res = await activityFormApi.autoguardar(activityId, versionRef.current!, snapshot);
        versionRef.current = res.version;
        serverAnswersRef.current = snapshot;
        setLastSavedAt(new Date());
        setState(dirtyRef.current ? "saving" : "saved");
      } catch (error) {
        if (error instanceof AxiosError && error.response?.status === 409) {
          conflictRef.current = true;
          clearTimer();
          const code = getApiErrorCode(error);
          // Ya enviado: no hay donde recuperarlo. Cualquier otro 409 (edicion simultanea,
          // actividad trabada o cancelada) conserva lo escrito para recuperarlo despues.
          if (code !== "FORM_ALREADY_SUBMITTED") {
            const edits = diffAnswers(answersRef.current, serverAnswersRef.current);
            if (Object.keys(edits).length > 0) setUnsavedEdits({ ...(readPending(activityId) ?? {}), ...edits });
          }
          // El message del backend ya viene listo para mostrar (dice que paso y, si lo enviaron, quien y cuando).
          const message = getApiErrorMessage(
            error,
            code === "FORM_EDIT_CONFLICT"
              ? "Otro delegado modificó el informe mientras escribías."
              : "El informe cambió y ya no se puede guardar esta versión."
          );
          setConflict({ message, code });
          setState("error");
          return;
        }
        // Red caida o 5xx: lo no guardado vuelve a quedar pendiente y se reintenta.
        dirtyRef.current = true;
        setState("error");
        clearTimer();
        timerRef.current = setTimeout(() => void flush(), RETRY_MS);
      }
    })();

    inFlightRef.current = run;
    try {
      await run;
    } finally {
      inFlightRef.current = null;
    }
    if (dirtyRef.current && !conflictRef.current && !timerRef.current) {
      await flush();
    }
  }, [activityId, setUnsavedEdits]);

  const setAnswer = useCallback(
    (key: string, value: AnswerValue) => {
      if (conflictRef.current) return;
      const next = { ...answersRef.current, [key]: value };
      answersRef.current = next;
      setAnswers(next);
      dirtyRef.current = true;

      clearTimer();
      if (firstChangeAtRef.current === null) firstChangeAtRef.current = Date.now();
      const waited = Date.now() - firstChangeAtRef.current;
      timerRef.current = setTimeout(
        () => {
          timerRef.current = null;
          firstChangeAtRef.current = null;
          void flush();
        },
        waited >= MAX_WAIT_MS ? 0 : DEBOUNCE_MS
      );
    },
    [flush]
  );

  /** Pone lo que no se pudo guardar sobre la version recargada y lo guarda. */
  const restoreUnsavedEdits = useCallback(() => {
    if (!unsavedEdits || conflictRef.current) return;
    for (const [key, value] of Object.entries(unsavedEdits)) setAnswer(key, value);
    setUnsavedEdits(null);
  }, [unsavedEdits, setAnswer, setUnsavedEdits]);

  const discardUnsavedEdits = useCallback(() => setUnsavedEdits(null), [setUnsavedEdits]);

  /**
   * Guarda YA lo pendiente y espera a que termine (antes de enviar).
   * Devuelve la version que dejo el ultimo PATCH (la que pide /enviar), o
   * null si hubo conflicto o error.
   */
  const saveNow = useCallback(async (): Promise<number | null> => {
    clearTimer();
    firstChangeAtRef.current = null;
    while (inFlightRef.current) await inFlightRef.current;
    if (dirtyRef.current) await flush();
    return conflictRef.current || dirtyRef.current ? null : versionRef.current;
  }, [flush]);

  // Al salir de la pantalla: manda lo pendiente (mejor esfuerzo) y avisa si se cierra la pestaña con cambios sin guardar.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current || inFlightRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      clearTimer();
      if (dirtyRef.current && !conflictRef.current) void flush();
    };
  }, [flush]);

  return {
    answers,
    setAnswer,
    state,
    conflict,
    lastSavedAt,
    reset,
    sync,
    saveNow,
    unsavedEdits,
    restoreUnsavedEdits,
    discardUnsavedEdits,
  };
}
