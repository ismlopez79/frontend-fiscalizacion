import { apiClient } from "./client";
import type {
  ProfileFieldDefinitionDto,
  ProfileFieldDefinitionRequest,
  ProfileFieldValueDto,
} from "@/types/profileField";

export const profileFieldApi = {
  // Administracion (PROFILE_FIELD_MANAGE)
  getAll: async (): Promise<ProfileFieldDefinitionDto[]> => {
    const { data } = await apiClient.get<ProfileFieldDefinitionDto[]>("/campos-perfil");
    return data;
  },
  create: async (body: ProfileFieldDefinitionRequest): Promise<ProfileFieldDefinitionDto> => {
    const { data } = await apiClient.post<ProfileFieldDefinitionDto>("/campos-perfil", body);
    return data;
  },
  update: async (id: number, body: ProfileFieldDefinitionRequest): Promise<ProfileFieldDefinitionDto> => {
    const { data } = await apiClient.put<ProfileFieldDefinitionDto>(`/campos-perfil/${id}`, body);
    return data;
  },
  setActive: async (id: number, active: boolean): Promise<ProfileFieldDefinitionDto> => {
    const { data } = await apiClient.patch<ProfileFieldDefinitionDto>(
      `/campos-perfil/${id}/${active ? "activar" : "desactivar"}`
    );
    return data;
  },

  // Autoservicio: permitido aun con el perfil incompleto (es lo que lo desbloquea).
  getMine: async (): Promise<ProfileFieldValueDto[]> => {
    const { data } = await apiClient.get<ProfileFieldValueDto[]>("/campos-perfil/mios");
    return data;
  },
  updateMine: async (values: Record<string, string>): Promise<ProfileFieldValueDto[]> => {
    const { data } = await apiClient.put<ProfileFieldValueDto[]>("/campos-perfil/mios", { values });
    return data;
  },

  // Ficha de otra persona (drawers de administracion)
  getForTemporaryDelegate: async (id: number): Promise<ProfileFieldValueDto[]> => {
    const { data } = await apiClient.get<ProfileFieldValueDto[]>(`/campos-perfil/delegados-temporales/${id}`);
    return data;
  },
  getForUser: async (id: number): Promise<ProfileFieldValueDto[]> => {
    const { data } = await apiClient.get<ProfileFieldValueDto[]>(`/campos-perfil/usuarios/${id}`);
    return data;
  },
};

/** Valor legible de un campo para fichas de solo lectura (fechas en DD/MM/AAAA). */
export function formatProfileFieldValue(field: ProfileFieldValueDto): string | null {
  if (!field.value) return null;
  if (field.fieldType === "DATE") {
    const [y, m, d] = field.value.split("-");
    return d && m && y ? `${d}/${m}/${y}` : field.value;
  }
  return field.value;
}
