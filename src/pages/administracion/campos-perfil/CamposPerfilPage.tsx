import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Chip, Collapse, IconButton, Stack, Tooltip } from "@mui/material";
import type { GridColDef } from "@mui/x-data-grid";
import AddIcon from "@mui/icons-material/AddRounded";
import EditIcon from "@mui/icons-material/EditOutlined";
import ToggleOnIcon from "@mui/icons-material/ToggleOnOutlined";
import ToggleOffIcon from "@mui/icons-material/ToggleOffOutlined";
import { profileFieldApi } from "@/api/profileFieldApi";
import { PageHeader } from "@/components/ui/PageHeader";
import { Callout } from "@/components/ui/Callout";
import { DataTable } from "@/components/ui/DataTable";
import { ConfirmacionAccion } from "@/components/ConfirmacionAccion";
import { ToastSnackbar } from "@/components/ToastSnackbar";
import { getApiErrorMessage } from "@/utils/apiError";
import { useToast } from "@/hooks/useToast";
import {
  PROFILE_FIELD_AUDIENCE_LABELS,
  PROFILE_FIELD_TYPE_LABELS,
  type ProfileFieldDefinitionDto,
} from "@/types/profileField";
import { CampoPerfilFormDialog } from "./CampoPerfilFormDialog";

type DialogState = { type: "closed" } | { type: "create" } | { type: "edit"; item: ProfileFieldDefinitionDto };

const CAMPOS_PERFIL_QUERY_KEY = ["campos-perfil"];

/**
 * Campos adicionales del perfil de los delegados. Cada campo obligatorio y activo bloquea el
 * sistema a las personas a las que aplica hasta que lo llenen en "Mi cuenta".
 */
export function CamposPerfilPage() {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<DialogState>({ type: "closed" });
  const [pendingActivation, setPendingActivation] = useState<ProfileFieldDefinitionDto | null>(null);
  const { toast, showToast, closeToast } = useToast();

  const query = useQuery({ queryKey: CAMPOS_PERFIL_QUERY_KEY, queryFn: profileFieldApi.getAll });

  const toggleMutation = useMutation({
    mutationFn: (target: ProfileFieldDefinitionDto) => profileFieldApi.setActive(target.id, !target.active),
    onSuccess: (_data, target) => {
      queryClient.invalidateQueries({ queryKey: CAMPOS_PERFIL_QUERY_KEY });
      showToast("success", target.active ? `"${target.label}" desactivado.` : `"${target.label}" activado.`);
    },
    onError: (error) => showToast("error", getApiErrorMessage(error, "No se pudo cambiar el estado.")),
  });

  const onToggle = (row: ProfileFieldDefinitionDto) => {
    // Activar un obligatorio bloquea de inmediato a todos a los que aplica: se confirma.
    if (!row.active && row.required) setPendingActivation(row);
    else toggleMutation.mutate(row);
  };

  const columns: GridColDef<ProfileFieldDefinitionDto>[] = useMemo(
    () => [
      { field: "displayOrder", headerName: "Orden", width: 80 },
      { field: "label", headerName: "Campo", cellClassName: "cell-strong", flex: 1, minWidth: 180 },
      {
        field: "fieldType",
        headerName: "Tipo",
        width: 150,
        valueGetter: (_v, row) => PROFILE_FIELD_TYPE_LABELS[row.fieldType],
      },
      {
        field: "appliesTo",
        headerName: "Aplica a",
        width: 190,
        valueGetter: (_v, row) => PROFILE_FIELD_AUDIENCE_LABELS[row.appliesTo],
      },
      {
        field: "required",
        headerName: "Obligatorio",
        width: 120,
        renderCell: (params) =>
          params.row.required ? (
            <Chip size="small" label="Obligatorio" color="warning" variant="outlined" />
          ) : (
            <Chip size="small" label="Opcional" variant="outlined" />
          ),
      },
      {
        field: "active",
        headerName: "Estado",
        width: 110,
        renderCell: (params) => (
          <Chip
            size="small"
            label={params.row.active ? "Activo" : "Inactivo"}
            color={params.row.active ? "success" : "default"}
            variant={params.row.active ? "filled" : "outlined"}
          />
        ),
      },
      {
        field: "actions",
        headerName: "Acciones",
        width: 110,
        sortable: false,
        filterable: false,
        renderCell: (params) => (
          <Stack direction="row" spacing={0.5}>
            <Tooltip title="Editar">
              <IconButton size="small" onClick={() => setDialog({ type: "edit", item: params.row })}>
                <EditIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={params.row.active ? "Desactivar" : "Activar"}>
              <IconButton size="small" disabled={toggleMutation.isPending} onClick={() => onToggle(params.row)}>
                {params.row.active ? <ToggleOnIcon fontSize="small" color="success" /> : <ToggleOffIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
          </Stack>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toggleMutation.isPending]
  );

  return (
    <Stack spacing={{ xs: 2, md: 2.5 }} sx={{ flexShrink: 0, pb: 2 }}>
      <PageHeader
        title="Campos de perfil"
        subtitle="Datos adicionales que deben llenar los delegados en «Mi cuenta». Un campo obligatorio y activo bloquea el sistema a quien aún no lo haya llenado. Desactivar no borra las respuestas."
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ type: "create" })}>
            Nuevo campo
          </Button>
        }
      />

      <Collapse in={query.isError}>
        <Callout tone="error" title="No se pudieron cargar los campos">
          {getApiErrorMessage(query.error, "Revisa tu conexión e inténtalo de nuevo.")}
        </Callout>
      </Collapse>

      <DataTable
        rows={query.data ?? []}
        columns={columns}
        loading={query.isLoading}
        initialState={{
          pagination: { paginationModel: { pageSize: 10 } },
          sorting: { sortModel: [{ field: "displayOrder", sort: "asc" }] },
        }}
        pageSizeOptions={[10, 25, 50]}
        empty={{ title: "Aún no hay campos adicionales", hint: "Usa el botón de arriba para agregar el primero." }}
      />

      <CampoPerfilFormDialog
        open={dialog.type !== "closed"}
        campo={dialog.type === "edit" ? dialog.item : null}
        onClose={() => setDialog({ type: "closed" })}
        onSaved={(saved) => showToast("success", `"${saved.label}" guardado.`)}
      />

      <ConfirmacionAccion
        open={!!pendingActivation}
        titulo={`Activar "${pendingActivation?.label ?? ""}"`}
        descripcion={`Es obligatorio: ${
          pendingActivation ? PROFILE_FIELD_AUDIENCE_LABELS[pendingActivation.appliesTo].toLowerCase() : ""
        } que aún no lo tengan quedarán bloqueados en «Mi cuenta» hasta llenarlo.`}
        confirmLabel="Activar"
        loading={toggleMutation.isPending}
        onConfirm={() => {
          if (pendingActivation) toggleMutation.mutate(pendingActivation);
          setPendingActivation(null);
        }}
        onCancel={() => setPendingActivation(null)}
      />

      <ToastSnackbar toast={toast} onClose={closeToast} />
    </Stack>
  );
}
