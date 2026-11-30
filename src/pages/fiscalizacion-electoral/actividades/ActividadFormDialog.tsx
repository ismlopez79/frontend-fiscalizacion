import { useEffect, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { activityApi } from "@/api/fiscalizacionFasesApi";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { getApiErrorMessage } from "@/utils/apiError";
import type { ElectoralPeriodDto } from "@/types/electoral";
import { ELECTION_TYPES, ELECTION_TYPE_LABELS, MAX_PHOTOS_LIMIT } from "@/types/fiscalizacionFases";
import type { ActivityDelegateType, ActivityDto, DelegateAvailabilityDto, ElectionType, PhaseDto } from "@/types/fiscalizacionFases";
import { TerritorioFields } from "../components/TerritorioFields";
import { shortTime } from "../fiscalizacionFasesUi";
import { DelegateMultiPicker, busyText, delegateKey, useDelegadosDisponibles } from "../components/DelegatePicker";

const MAX_DELEGATES = 30;

const schema = z.object({
  phaseId: z.number().min(1, "Elige la fase"),
  activityDate: z.string().min(1, "La fecha es obligatoria"),
  /** "HH:mm" o vacio (sin hora: va al final del dia del delegado). */
  startTime: z.string().refine((v) => v === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "Escribe la hora como HH:mm"),
  departmentId: z.number().nullable(),
  districtId: z.number({ invalid_type_error: "Elige el distrito" }).nullable().refine((v) => !!v, "Elige el distrito"),
  placeName: z.string().trim().min(1, "Escribe el lugar").max(200, "Máximo 200 caracteres"),
  address: z.string().trim().max(300, "Máximo 300 caracteres"),
  electionType: z.enum(["PRESIDENCIAL", "LEGISLATIVA", "MUNICIPAL"]).nullable(),
  notes: z.string().trim().max(1000, "Máximo 1000 caracteres"),
  temporaryDelegateIds: z.array(z.number()).max(MAX_DELEGATES, `Máximo ${MAX_DELEGATES}`),
  userIds: z.array(z.number()).max(MAX_DELEGATES, `Máximo ${MAX_DELEGATES}`),
  /** Vacio = usa el tope por defecto del backend. */
  maxPhotos: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d+$/.test(v), "Escribe un número entero")
    .refine((v) => v === "" || Number(v) >= 1, "Debe ser al menos 1")
    .refine((v) => v === "" || Number(v) <= MAX_PHOTOS_LIMIT, `No puede ser mayor que ${MAX_PHOTOS_LIMIT}`),
});

type FormValues = z.infer<typeof schema>;

interface ActividadFormDialogProps {
  open: boolean;
  /** null = crear. */
  activity: ActivityDto | null;
  period: ElectoralPeriodDto | null;
  phases: PhaseDto[];
  onClose: () => void;
  onSaved: (activity: ActivityDto, created: boolean) => void;
}

function emptyValues(phases: PhaseDto[]): FormValues {
  return {
    phaseId: phases.length === 1 ? phases[0].id : 0,
    activityDate: "",
    startTime: "",
    departmentId: null,
    districtId: null,
    placeName: "",
    address: "",
    electionType: null,
    notes: "",
    temporaryDelegateIds: [],
    userIds: [],
    maxPhotos: "",
  };
}

/**
 * Crear o corregir una actividad. Al crear se elige la fase y el equipo;
 * al editar, la fase y los delegados ya no se tocan aqui (los delegados se
 * gestionan en el detalle). El tipo de eleccion solo aparece si la fase lo
 * pide: el backend responde 409 si sobra o si falta.
 */
export function ActividadFormDialog({ open, activity, period, phases, onClose, onSaved }: ActividadFormDialogProps) {
  const queryClient = useQueryClient();
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const isEdit = !!activity;
  const [submitError, setSubmitError] = useState<string | null>(null);

  const { control, handleSubmit, reset, setValue, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: emptyValues(phases),
  });

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    reset(
      activity
        ? {
            phaseId: activity.phaseId,
            activityDate: activity.activityDate,
            startTime: shortTime(activity.startTime) ?? "",
            departmentId: activity.departmentId,
            districtId: activity.districtId,
            placeName: activity.placeName,
            address: activity.address ?? "",
            electionType: activity.electionType,
            notes: activity.notes ?? "",
            temporaryDelegateIds: [],
            userIds: [],
            // Solo se precarga si es propio; si usa el por defecto queda vacio (y se reenvia null).
            maxPhotos: activity.customMaxPhotos ? String(activity.maxPhotos) : "",
          }
        : emptyValues(phases)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activity, reset]);

  const phaseId = useWatch({ control, name: "phaseId" });
  const phase = phases.find((p) => p.id === phaseId);
  // Al editar una actividad cuya fase ya no esta activa, se respeta lo que ya tenia.
  const needsElectionType = phase ? phase.requiresElectionType : !!activity?.electionType;

  useEffect(() => {
    if (!needsElectionType) setValue("electionType", null);
  }, [needsElectionType, setValue]);

  // Agenda del equipo en la fecha elegida: un delegado puede tener varias
  // actividades el mismo dia (las trabaja en orden de hora); solo se avisa.
  const activityDate = useWatch({ control, name: "activityDate" });
  const disponibilidad = useDelegadosDisponibles(open ? period?.id : null, activityDate || null);
  const availability = disponibilidad.data ?? [];

  const temporaryIds = useWatch({ control, name: "temporaryDelegateIds" });
  const userIds = useWatch({ control, name: "userIds" });
  const selectedKeys = [
    ...temporaryIds.map((id) => delegateKey({ delegateType: "TEMPORARY", delegateId: id })),
    ...userIds.map((id) => delegateKey({ delegateType: "PERMANENT", delegateId: id })),
  ];
  const setSelected = (keys: string[]) => {
    const pick = (type: string) =>
      keys.filter((k) => k.startsWith(`${type}:`)).map((k) => Number(k.split(":")[1])).slice(0, MAX_DELEGATES);
    setValue("temporaryDelegateIds", pick("TEMPORARY"), { shouldValidate: true });
    setValue("userIds", pick("PERMANENT"), { shouldValidate: true });
  };

  // Un selector por tipo: temporales y permanentes (DIGITADOR) van en secciones separadas.
  const pickerFor = (type: ActivityDelegateType) => ({
    options: availability.filter((d) => d.delegateType === type),
    value: selectedKeys.filter((k) => k.startsWith(`${type}:`)),
    onChange: (keys: string[]) => {
      setSelected([...selectedKeys.filter((k) => !k.startsWith(`${type}:`)), ...keys]);
    },
  });

  // Elegidos que ese dia ya tienen otras actividades: se asignan igual, solo se avisa el orden.
  const selectedWithOthers = !isEdit ? availability.filter((d) => selectedKeys.includes(delegateKey(d)) && busyText(d)) : [];

  // Al corregir la fecha: el equipo actual puede tener otras actividades el dia nuevo (solo aviso).
  const teamOthers =
    isEdit && activity && activityDate && activityDate !== activity.activityDate
      ? availability.filter(
          (d) =>
            busyText(d, activity.id) &&
            activity.delegates.some((m) => m.delegateType === d.delegateType && m.delegateId === d.delegateId)
        )
      : [];

  const mutation = useMutation({
    mutationFn: (v: FormValues) => {
      const common = {
        activityDate: v.activityDate,
        // En el PUT, null borra la hora: se manda siempre lo que hay en el campo.
        startTime: v.startTime || null,
        districtId: v.districtId!,
        placeName: v.placeName.trim(),
        address: v.address.trim() || null,
        electionType: needsElectionType ? v.electionType : null,
        notes: v.notes.trim() || null,
        maxPhotos: v.maxPhotos.trim() ? Number(v.maxPhotos) : null,
      };
      return activity
        ? activityApi.actualizar(activity.id, { ...common, active: activity.active })
        : activityApi.crear({ ...common, phaseId: v.phaseId, temporaryDelegateIds: v.temporaryDelegateIds, userIds: v.userIds });
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["actividades"] });
      onSaved(saved, !isEdit);
    },
    onError: (error) => setSubmitError(getApiErrorMessage(error, "No se pudo guardar la actividad.")),
  });

  const onSubmit = handleSubmit((v) => {
    if (needsElectionType && !v.electionType) {
      setSubmitError("Esta fase pide el tipo de elección.");
      return;
    }
    setSubmitError(null);
    mutation.mutate(v);
  });

  return (
    <Dialog open={open} onClose={mutation.isPending ? undefined : onClose} maxWidth="sm" fullWidth fullScreen={fullScreen}>
      <DialogTitle>{isEdit ? "Corregir actividad" : "Nueva actividad"}</DialogTitle>
      <Box component="form" onSubmit={onSubmit} noValidate sx={{ display: "contents" }}>
        <DialogContent>
          <Stack spacing={2.25}>
            {submitError && <Alert severity="error">{submitError}</Alert>}

            {isEdit ? (
              <Box>
                <Typography variant="caption" component="div">
                  Fase
                </Typography>
                <Typography sx={{ fontWeight: 700, color: "text.primary" }}>{activity.phaseName}</Typography>
              </Box>
            ) : (
              <Controller
                name="phaseId"
                control={control}
                render={({ field }) => (
                  <TextField
                    select
                    label="Fase"
                    fullWidth
                    value={field.value || ""}
                    onChange={(e) => field.onChange(Number(e.target.value))}
                    error={!!errors.phaseId}
                    helperText={errors.phaseId?.message ?? (phase ? `Formato: ${phase.formTemplateName ?? phase.formTemplateCode}` : undefined)}
                  >
                    {phases.map((p) => (
                      <MenuItem key={p.id} value={p.id}>
                        {p.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            )}

            <Stack direction={{ xs: "column", sm: "row" }} gap={2.25} alignItems="flex-start">
              <Controller
                name="activityDate"
                control={control}
                render={({ field }) => (
                  <TextField
                    {...field}
                    type="date"
                    label="Fecha"
                    fullWidth
                    InputLabelProps={{ shrink: true }}
                    inputProps={{ min: period?.startDate, max: period?.endDate }}
                    error={!!errors.activityDate}
                    helperText={errors.activityDate?.message ?? (period ? `Dentro del período: ${period.startDate} a ${period.endDate}` : undefined)}
                    sx={{ flex: 1.4, "& input": { fontVariantNumeric: "tabular-nums" } }}
                  />
                )}
              />
              <Controller
                name="startTime"
                control={control}
                render={({ field }) => (
                  <TextField
                    {...field}
                    type="time"
                    label="Hora de inicio (opcional)"
                    fullWidth
                    InputLabelProps={{ shrink: true }}
                    inputProps={{ step: 300 }}
                    error={!!errors.startTime}
                    helperText={errors.startTime?.message ?? "Ordena las actividades del día del delegado. Sin hora va al final."}
                    sx={{ flex: 1, "& input": { fontVariantNumeric: "tabular-nums" } }}
                  />
                )}
              />
            </Stack>

            {needsElectionType && (
              <Controller
                name="electionType"
                control={control}
                render={({ field }) => (
                  <Box>
                    <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600, mb: 0.75 }}>
                      Tipo de elección
                    </Typography>
                    <SegmentedControl<ElectionType>
                      ariaLabel="Tipo de elección"
                      options={ELECTION_TYPES.map((t) => ({ value: t, label: ELECTION_TYPE_LABELS[t] }))}
                      value={field.value}
                      onChange={field.onChange}
                    />
                  </Box>
                )}
              />
            )}

            <Controller
              name="districtId"
              control={control}
              render={({ field }) => (
                <Controller
                  name="departmentId"
                  control={control}
                  render={({ field: dep }) => (
                    <TerritorioFields
                      departmentId={dep.value}
                      districtId={field.value}
                      onChange={(next) => {
                        dep.onChange(next.departmentId);
                        field.onChange(next.districtId);
                      }}
                      errors={{ districtId: errors.districtId?.message }}
                    />
                  )}
                />
              )}
            />

            <Controller
              name="placeName"
              control={control}
              render={({ field }) => (
                <TextField
                  {...field}
                  label="Lugar"
                  placeholder="Centro Escolar República de Panamá"
                  fullWidth
                  error={!!errors.placeName}
                  helperText={errors.placeName?.message}
                />
              )}
            />
            <Controller
              name="address"
              control={control}
              render={({ field }) => (
                <TextField {...field} label="Dirección (opcional)" fullWidth error={!!errors.address} helperText={errors.address?.message} />
              )}
            />
            <Controller
              name="notes"
              control={control}
              render={({ field }) => (
                <TextField
                  {...field}
                  label="Indicaciones para el equipo (opcional)"
                  placeholder="Presentarse 7:30 am"
                  fullWidth
                  multiline
                  minRows={2}
                  error={!!errors.notes}
                  helperText={errors.notes?.message}
                />
              )}
            />

            <Controller
              name="maxPhotos"
              control={control}
              render={({ field }) => (
                <TextField
                  {...field}
                  label="Máximo de fotos (opcional)"
                  placeholder={isEdit && !activity.customMaxPhotos ? String(activity.maxPhotos) : undefined}
                  fullWidth
                  inputProps={{ inputMode: "numeric", maxLength: 2 }}
                  error={!!errors.maxPhotos}
                  helperText={
                    errors.maxPhotos?.message ??
                    `De 1 a ${MAX_PHOTOS_LIMIT}. Vacío usa el máximo por defecto${
                      isEdit && !activity.customMaxPhotos ? ` (${activity.maxPhotos})` : ""
                    }.${isEdit ? " No puede quedar por debajo de las fotos ya subidas." : ""}`
                  }
                  sx={{ "& input": { fontVariantNumeric: "tabular-nums" } }}
                />
              )}
            />

            {!isEdit && (
              <Stack spacing={2.25}>
                <DelegateMultiPicker
                  {...pickerFor("TEMPORARY")}
                  loading={disponibilidad.isLoading}
                  disabledHint={!activityDate ? "Elige primero la fecha para ver quién está libre" : undefined}
                  label="Delegados temporales"
                  error={!!errors.temporaryDelegateIds}
                  helperText={
                    errors.temporaryDelegateIds?.message ??
                    `Del período, hasta ${MAX_DELEGATES}. Se puede elegir a quien ya tiene otra actividad ese día: las hará en orden de hora.`
                  }
                />
                <DelegateMultiPicker
                  {...pickerFor("PERMANENT")}
                  loading={disponibilidad.isLoading}
                  disabledHint={!activityDate ? "Elige primero la fecha para ver quién está libre" : undefined}
                  label="Delegados permanentes (DIGITADOR)"
                  error={!!errors.userIds}
                  helperText={errors.userIds?.message ?? `Usuarios con rol DIGITADOR, hasta ${MAX_DELEGATES}.`}
                />
                {selectedWithOthers.length > 0 && (
                  <DayAgendaAlert
                    intro={
                      selectedWithOthers.length === 1
                        ? "Este delegado ya tiene otra actividad ese día:"
                        : "Estos delegados ya tienen otras actividades ese día:"
                    }
                    list={selectedWithOthers}
                  />
                )}
              </Stack>
            )}

            {teamOthers.length > 0 && activity && (
              <DayAgendaAlert
                intro={
                  teamOthers.length === 1
                    ? "En la nueva fecha este delegado ya tiene otra actividad:"
                    : "En la nueva fecha estos delegados ya tienen otras actividades:"
                }
                list={teamOthers}
                excludeActivityId={activity.id}
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} color="inherit" disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" disabled={mutation.isPending}>
            {mutation.isPending ? "Guardando…" : isEdit ? "Guardar cambios" : "Crear actividad"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** Aviso (no bloquea): el delegado hara sus actividades del dia en orden de hora. */
function DayAgendaAlert({
  intro,
  list,
  excludeActivityId,
}: {
  intro: string;
  list: DelegateAvailabilityDto[];
  excludeActivityId?: number;
}) {
  return (
    <Alert severity="info">
      {intro}
      <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.25 }}>
        {list.map((d) => (
          <li key={delegateKey(d)}>
            <strong>{d.fullName}</strong> — {busyText(d, excludeActivityId)?.replace("Ya tiene: ", "")}
          </li>
        ))}
      </Box>
      Las hará en orden de hora de inicio: cada una se le habilita al enviar el informe de la anterior.
    </Alert>
  );
}
