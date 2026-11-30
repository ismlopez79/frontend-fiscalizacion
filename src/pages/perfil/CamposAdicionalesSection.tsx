import { useEffect, useMemo, useState } from "react";
import { Box, Button, Collapse, MenuItem, Skeleton, Stack, TextField } from "@mui/material";
import { SectionHeader, Surface } from "@/components/ui/Surface";
import { Callout } from "@/components/ui/Callout";
import { getApiErrorMessage } from "@/utils/apiError";
import { useMyProfileFields } from "@/hooks/useMyProfileFields";
import type { ProfileFieldValueDto } from "@/types/profileField";

type Values = Record<string, string>;

function toValues(fields: ProfileFieldValueDto[]): Values {
  return Object.fromEntries(fields.map((f) => [f.code, f.value ?? ""]));
}

/** Mismas reglas que valida el backend (ProfileFieldService.validate), para avisar antes de enviar. */
function validate(field: ProfileFieldValueDto, raw: string): string | null {
  const value = raw.trim();
  if (!value) return field.required ? "Obligatorio." : null;
  if (field.maxLength && value.length > field.maxLength) return `Máximo ${field.maxLength} caracteres.`;
  if (field.fieldType === "NUMBER" && !/^-?\d+(\.\d+)?$/.test(value)) return "Debe ser un número.";
  if (field.fieldType === "SELECT" && !field.options.includes(value)) return "Elige una opción de la lista.";
  return null;
}

/**
 * Campos adicionales del perfil que define el administrador (Administración → Campos de perfil).
 * Se dibujan segun su tipo; los obligatorios cuentan para "perfil completo" igual que correo,
 * telefono y foto. Si no hay ninguno activo para esta cuenta, la seccion no se muestra.
 */
export function CamposAdicionalesSection({ onSaved }: { onSaved: () => void }) {
  const { query, updateMutation } = useMyProfileFields();
  const fields = useMemo(() => query.data ?? [], [query.data]);
  const saved = useMemo(() => toValues(fields), [fields]);

  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    setValues(saved);
    setErrors({});
  }, [saved]);

  if (query.isLoading) {
    return (
      <Surface>
        <Skeleton variant="rounded" height={40} sx={{ borderRadius: "10px" }} />
      </Surface>
    );
  }
  if (query.isError) {
    return (
      <Callout tone="error" title="No se pudieron cargar los datos adicionales">
        {getApiErrorMessage(query.error, "Revisa tu conexión e inténtalo de nuevo.")}
      </Callout>
    );
  }
  if (fields.length === 0) return null;

  const changed = fields.filter((f) => (values[f.code] ?? "").trim() !== (saved[f.code] ?? "").trim());
  const isDirty = changed.length > 0;

  const setValue = (code: string, value: string) => {
    setValues((prev) => ({ ...prev, [code]: value }));
    setErrors((prev) => {
      if (!prev[code]) return prev;
      const rest = { ...prev };
      delete rest[code];
      return rest;
    });
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDirty) return;
    // Solo lo que cambio (igual que el backend, que no toca lo ausente): si el admin quito una
    // opcion o acorto el largo, un valor viejo no debe impedir guardar los demas campos.
    const nextErrors: Record<string, string> = {};
    for (const field of changed) {
      const error = validate(field, values[field.code] ?? "");
      if (error) nextErrors[field.code] = error;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitError(null);
    try {
      // Solo lo que cambio: un codigo ausente el backend no lo toca.
      await updateMutation.mutateAsync(Object.fromEntries(changed.map((f) => [f.code, (values[f.code] ?? "").trim()])));
      onSaved();
    } catch (error) {
      setSubmitError(getApiErrorMessage(error, "No se pudieron guardar tus datos."));
    }
  };

  return (
    <Surface>
      <SectionHeader title="Datos adicionales" subtitle="Información que la institución solicita en tu perfil." />
      <Box component="form" onSubmit={onSubmit} noValidate>
        <Collapse in={!!submitError}>
          <Box sx={{ mb: 2 }}>
            <Callout tone="error" title="No se guardaron los cambios">
              {submitError}
            </Callout>
          </Box>
        </Collapse>

        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2 }}>
          {fields.map((field) => (
            <Box key={field.code} sx={{ gridColumn: field.fieldType === "TEXTAREA" ? "1 / -1" : undefined }}>
              <FieldInput
                field={field}
                value={values[field.code] ?? ""}
                error={errors[field.code]}
                onChange={(v) => setValue(field.code, v)}
              />
            </Box>
          ))}
        </Box>

        <Stack direction="row" gap={1.25} justifyContent="flex-end" sx={{ mt: 2.5 }}>
          {isDirty && !updateMutation.isPending && (
            <Button
              color="inherit"
              onClick={() => {
                setValues(saved);
                setErrors({});
              }}
            >
              Descartar
            </Button>
          )}
          <Button type="submit" variant="contained" disabled={!isDirty || updateMutation.isPending} sx={{ minWidth: 156 }}>
            {updateMutation.isPending ? "Guardando…" : "Guardar cambios"}
          </Button>
        </Stack>
      </Box>
    </Surface>
  );
}

function FieldInput({
  field,
  value,
  error,
  onChange,
}: {
  field: ProfileFieldValueDto;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const helper = error ?? (field.required ? "Obligatorio." : "Opcional.");
  const common = {
    label: field.label,
    fullWidth: true,
    value,
    error: !!error,
    helperText: helper,
    InputLabelProps: { shrink: true },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value),
  };

  switch (field.fieldType) {
    case "TEXTAREA":
      return <TextField {...common} multiline minRows={3} inputProps={{ maxLength: field.maxLength ?? undefined }} />;
    case "NUMBER":
      return <TextField {...common} inputProps={{ inputMode: "decimal" }} />;
    case "DATE":
      return <TextField {...common} type="date" />;
    case "SELECT":
      return (
        <TextField {...common} select>
          {!field.required && (
            <MenuItem value="">
              <em>Sin especificar</em>
            </MenuItem>
          )}
          {/* Valor guardado de una opcion que el admin ya quito: se muestra para no dejar la casilla en blanco. */}
          {value && !field.options.includes(value) && (
            <MenuItem value={value} disabled>
              {value} (ya no disponible)
            </MenuItem>
          )}
          {field.options.map((option) => (
            <MenuItem key={option} value={option}>
              {option}
            </MenuItem>
          ))}
        </TextField>
      );
    default:
      return <TextField {...common} inputProps={{ maxLength: field.maxLength ?? undefined }} />;
  }
}
