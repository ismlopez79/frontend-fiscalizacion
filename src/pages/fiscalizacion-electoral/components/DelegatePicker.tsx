import { useQuery } from "@tanstack/react-query";
import { Autocomplete, Box, Stack, TextField, Typography } from "@mui/material";
import { activityApi } from "@/api/fiscalizacionFasesApi";
import { designTokens } from "@/theme/theme";
import type { DelegateAvailabilityDto, DelegateDayActivity } from "@/types/fiscalizacionFases";
import { DelegateAvatar, shortTime } from "../fiscalizacionFasesUi";

/** Llave unica de un delegado entre las dos fuentes (temporal / permanente). */
export const delegateKey = (d: { delegateType: string; delegateId: number }) => `${d.delegateType}:${d.delegateId}`;

/** Actividades que el delegado ya tiene ese dia (sin contar excludeActivityId, p. ej. la que se edita). */
export function dayActivities(d: DelegateAvailabilityDto, excludeActivityId?: number): DelegateDayActivity[] {
  const list = d.sameDayActivities ?? (d.busyIn ? [d.busyIn] : []);
  return list.filter((x) => x.activityId !== excludeActivityId);
}

/** "08:00 Fiscalización de capacitaciones JEM, Centro Escolar" */
export function dayActivityLabel(x: DelegateDayActivity): string {
  const time = shortTime(x.startTime);
  return `${time ? `${time} ` : "Sin hora · "}${x.phaseName}, ${x.placeName}`;
}

/** Aviso "Ya tiene: 08:00 Capacitación JEM…; 13:00 …". null si ese dia no tiene otras. Solo informa: si se puede asignar. */
export function busyText(d: DelegateAvailabilityDto, excludeActivityId?: number): string | null {
  const list = dayActivities(d, excludeActivityId);
  if (list.length === 0) return null;
  return `Ya tiene: ${list.map(dayActivityLabel).join("; ")}`;
}

/** Disponibilidad de todos los delegados asignables en una fecha. Solo admin (ASSIGNMENT_MANAGE). */
export function useDelegadosDisponibles(periodId: number | null | undefined, fecha: string | null | undefined) {
  return useQuery({
    queryKey: ["actividades", "delegados-disponibles", periodId ?? null, fecha ?? null],
    queryFn: () => activityApi.getDelegadosDisponibles(periodId!, fecha!),
    enabled: !!periodId && !!fecha,
  });
}

/** Libres primero (por nombre); los que ya tienen actividades ese dia despues. Todos se pueden elegir. */
function sortOptions(list: DelegateAvailabilityDto[], excludeActivityId?: number): DelegateAvailabilityDto[] {
  const busy = (d: DelegateAvailabilityDto) => Number(dayActivities(d, excludeActivityId).length > 0);
  return [...list].sort((a, b) => busy(a) - busy(b) || a.fullName.localeCompare(b.fullName));
}

function groupOf(d: DelegateAvailabilityDto, excludeActivityId?: number): string {
  return dayActivities(d, excludeActivityId).length > 0 ? "Ya tienen actividades ese día" : "Libres ese día";
}

function Option({ d, excludeActivityId }: { d: DelegateAvailabilityDto; excludeActivityId?: number }) {
  const busy = busyText(d, excludeActivityId);
  return (
    <Stack direction="row" alignItems="center" gap={1.25} sx={{ minWidth: 0, py: 0.25 }}>
      <DelegateAvatar name={d.fullName} size={28} />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ color: "text.primary", fontWeight: 600 }}>
          {d.fullName}
        </Typography>
        {busy && (
          <Typography variant="caption" component="div" sx={{ color: designTokens.status.warning.fg, whiteSpace: "normal" }}>
            {busy}
          </Typography>
        )}
      </Box>
    </Stack>
  );
}

interface BaseProps {
  options: DelegateAvailabilityDto[];
  loading?: boolean;
  /** Sin fecha todavia: no se sabe quien esta libre. */
  disabledHint?: string;
  label?: string;
  placeholder?: string;
  helperText?: string;
  error?: boolean;
  size?: "small" | "medium";
  /** Actividad que se esta editando: no cuenta como "ya tiene" para su propio equipo. */
  excludeActivityId?: number;
}

const noOptions = "No hay delegados para asignar";

/** Varios delegados (crear actividad). Quien ya tiene actividades ese dia se puede elegir; solo se avisa. */
export function DelegateMultiPicker({
  options,
  value,
  onChange,
  loading,
  disabledHint,
  label = "Delegados",
  placeholder = "Busca por nombre",
  helperText,
  error,
  excludeActivityId,
}: BaseProps & { value: string[]; onChange: (keys: string[]) => void }) {
  const sorted = sortOptions(options, excludeActivityId);
  return (
    <Autocomplete<DelegateAvailabilityDto, true>
      multiple
      options={sorted}
      loading={loading}
      disabled={!!disabledHint}
      value={sorted.filter((d) => value.includes(delegateKey(d)))}
      onChange={(_, list) => onChange(list.map(delegateKey))}
      getOptionLabel={(d) => d.fullName}
      isOptionEqualToValue={(a, b) => delegateKey(a) === delegateKey(b)}
      groupBy={(d) => groupOf(d, excludeActivityId)}
      filterSelectedOptions
      disableCloseOnSelect
      noOptionsText={noOptions}
      loadingText="Revisando la agenda del día…"
      ChipProps={{ size: "small" }}
      renderOption={(props, d) => (
        <Box component="li" {...props} key={delegateKey(d)}>
          <Option d={d} excludeActivityId={excludeActivityId} />
        </Box>
      )}
      renderInput={(params) => (
        <TextField {...params} label={label} placeholder={disabledHint ? undefined : placeholder} error={error} helperText={disabledHint ?? helperText} />
      )}
    />
  );
}

/** Un delegado (agregar al equipo de una actividad ya creada). */
export function DelegateSinglePicker({
  options,
  value,
  onChange,
  loading,
  disabledHint,
  placeholder = "Busca por nombre",
  size = "small",
  excludeActivityId,
}: BaseProps & { value: DelegateAvailabilityDto | null; onChange: (d: DelegateAvailabilityDto | null) => void }) {
  const sorted = sortOptions(options, excludeActivityId);
  return (
    <Autocomplete<DelegateAvailabilityDto>
      size={size}
      options={sorted}
      loading={loading}
      disabled={!!disabledHint}
      value={value}
      onChange={(_, d) => onChange(d)}
      getOptionLabel={(d) => d.fullName}
      isOptionEqualToValue={(a, b) => delegateKey(a) === delegateKey(b)}
      groupBy={(d) => groupOf(d, excludeActivityId)}
      noOptionsText={noOptions}
      loadingText="Revisando la agenda del día…"
      sx={{ flex: 1, minWidth: 0 }}
      renderOption={(props, d) => (
        <Box component="li" {...props} key={delegateKey(d)}>
          <Option d={d} excludeActivityId={excludeActivityId} />
        </Box>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder={disabledHint ?? placeholder}
          inputProps={{ ...params.inputProps, "aria-label": "Delegado" }}
        />
      )}
    />
  );
}
