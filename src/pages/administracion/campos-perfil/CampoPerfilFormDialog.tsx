import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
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
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { profileFieldApi } from "@/api/profileFieldApi";
import { getApiErrorMessage } from "@/utils/apiError";
import {
  PROFILE_FIELD_AUDIENCE_LABELS,
  PROFILE_FIELD_TYPE_LABELS,
  type ProfileFieldAudience,
  type ProfileFieldDefinitionDto,
  type ProfileFieldType,
} from "@/types/profileField";

const FIELD_TYPES = Object.keys(PROFILE_FIELD_TYPE_LABELS) as ProfileFieldType[];
const AUDIENCES: ProfileFieldAudience[] = ["TEMPORARY", "PERMANENT", "BOTH"];

/** Una opcion por linea; vacias y repetidas se descartan (igual que el backend). */
function parseOptions(text: string): string[] {
  return Array.from(new Set(text.split("\n").map((o) => o.trim()).filter(Boolean)));
}

const schema = z
  .object({
    label: z.string().trim().min(1, "La etiqueta es obligatoria").max(100, "Máximo 100 caracteres"),
    fieldType: z.enum(["TEXT", "TEXTAREA", "NUMBER", "DATE", "SELECT"]),
    appliesTo: z.enum(["PERMANENT", "TEMPORARY", "BOTH"]),
    required: z.boolean(),
    optionsText: z.string(),
    maxLength: z.string().regex(/^\d*$/, "Debe ser un número entero"),
    displayOrder: z.number({ invalid_type_error: "Debe ser un número" }).int().min(0, "Debe ser 0 o mayor"),
    active: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.fieldType === "SELECT" && parseOptions(v.optionsText).length === 0) {
      ctx.addIssue({ code: "custom", path: ["optionsText"], message: "Agrega al menos una opción" });
    }
    const max = v.maxLength ? Number(v.maxLength) : null;
    if (max !== null && (max < 1 || max > 1000)) {
      ctx.addIssue({ code: "custom", path: ["maxLength"], message: "Entre 1 y 1000" });
    }
  });

type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  label: "",
  fieldType: "TEXT",
  appliesTo: "TEMPORARY",
  required: true,
  optionsText: "",
  maxLength: "",
  displayOrder: 0,
  active: true,
};

interface Props {
  open: boolean;
  campo: ProfileFieldDefinitionDto | null;
  onClose: () => void;
  onSaved: (saved: ProfileFieldDefinitionDto) => void;
}

export function CampoPerfilFormDialog({ open, campo, onClose, onSaved }: Props) {
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const isEdit = !!campo;

  const {
    control,
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    reset(
      campo
        ? {
            label: campo.label,
            fieldType: campo.fieldType,
            appliesTo: campo.appliesTo,
            required: campo.required,
            optionsText: campo.options.join("\n"),
            maxLength: campo.maxLength?.toString() ?? "",
            displayOrder: campo.displayOrder,
            active: campo.active,
          }
        : EMPTY
    );
  }, [open, campo, reset]);

  const fieldType = watch("fieldType");
  const required = watch("required");
  const active = watch("active");
  const isText = fieldType === "TEXT" || fieldType === "TEXTAREA";
  // Pasar a "obligatorio + activo" bloquea a quienes aun no lo llenaron: se avisa antes de guardar.
  const willBlock = required && active && !(campo?.required && campo?.active);

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const body = {
        label: values.label.trim(),
        fieldType: values.fieldType,
        appliesTo: values.appliesTo,
        required: values.required,
        options: values.fieldType === "SELECT" ? parseOptions(values.optionsText) : [],
        maxLength: isText && values.maxLength ? Number(values.maxLength) : null,
        displayOrder: values.displayOrder,
        active: values.active,
      };
      return isEdit ? profileFieldApi.update(campo!.id, body) : profileFieldApi.create(body);
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["campos-perfil"] });
      onSaved(saved);
      onClose();
    },
    onError: (error) => setSubmitError(getApiErrorMessage(error, "No se pudo guardar el campo.")),
  });

  const onSubmit = handleSubmit((values) => {
    setSubmitError(null);
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{isEdit ? "Editar campo de perfil" : "Nuevo campo de perfil"}</DialogTitle>
      <Box component="form" onSubmit={onSubmit} noValidate>
        <DialogContent>
          <Stack spacing={2.25}>
            {submitError && <Alert severity="error">{submitError}</Alert>}

            <TextField
              label="Etiqueta"
              fullWidth
              placeholder="Residencia"
              error={!!errors.label}
              helperText={errors.label?.message ?? (campo ? `Código interno: ${campo.code}` : "Es lo que verá el delegado.")}
              {...register("label")}
            />

            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <Controller
                name="fieldType"
                control={control}
                render={({ field }) => (
                  <TextField
                    {...field}
                    select
                    label="Tipo de campo"
                    fullWidth
                    disabled={!!campo?.hasValues}
                    helperText={campo?.hasValues ? "Ya tiene respuestas: el tipo no se puede cambiar." : " "}
                  >
                    {FIELD_TYPES.map((t) => (
                      <MenuItem key={t} value={t}>
                        {PROFILE_FIELD_TYPE_LABELS[t]}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
              <Controller
                name="appliesTo"
                control={control}
                render={({ field }) => (
                  <TextField {...field} select label="Aplica a" fullWidth helperText=" ">
                    {AUDIENCES.map((a) => (
                      <MenuItem key={a} value={a}>
                        {PROFILE_FIELD_AUDIENCE_LABELS[a]}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Stack>

            {fieldType === "SELECT" && (
              <TextField
                label="Opciones"
                fullWidth
                multiline
                minRows={3}
                placeholder={"Bachiller\nTécnico\nUniversitario"}
                error={!!errors.optionsText}
                helperText={errors.optionsText?.message ?? "Una opción por línea."}
                {...register("optionsText")}
              />
            )}

            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              {isText && (
                <TextField
                  label="Largo máximo (opcional)"
                  fullWidth
                  inputProps={{ inputMode: "numeric" }}
                  error={!!errors.maxLength}
                  helperText={errors.maxLength?.message ?? (fieldType === "TEXTAREA" ? "Por defecto 1000." : "Por defecto 255.")}
                  {...register("maxLength")}
                />
              )}
              <Controller
                name="displayOrder"
                control={control}
                render={({ field }) => (
                  <TextField
                    label="Orden"
                    type="number"
                    fullWidth
                    value={field.value}
                    onChange={(e) => field.onChange(e.target.value === "" ? 0 : Number(e.target.value))}
                    error={!!errors.displayOrder}
                    helperText={errors.displayOrder?.message ?? "Posición en «Mi cuenta»."}
                  />
                )}
              />
            </Stack>

            <Stack direction="row" spacing={3}>
              <Controller
                name="required"
                control={control}
                render={({ field }) => (
                  <FormControlLabel
                    control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                    label={<Typography variant="body2">{field.value ? "Obligatorio" : "Opcional"}</Typography>}
                  />
                )}
              />
              <Controller
                name="active"
                control={control}
                render={({ field }) => (
                  <FormControlLabel
                    control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                    label={<Typography variant="body2">{field.value ? "Activo" : "Inactivo"}</Typography>}
                  />
                )}
              />
            </Stack>

            {willBlock && (
              <Alert severity="warning">
                Al guardar, quienes aún no tengan este dato quedarán bloqueados en «Mi cuenta» hasta llenarlo.
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} color="inherit" disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" disabled={mutation.isPending}>
            {isEdit ? "Guardar cambios" : "Crear campo"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
