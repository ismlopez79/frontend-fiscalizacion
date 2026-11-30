/** Campos adicionales del perfil (backend V45, /campos-perfil). */

export type ProfileFieldType = "TEXT" | "TEXTAREA" | "NUMBER" | "DATE" | "SELECT";

/** A quien aplica: delegados permanentes (users), temporales o ambos. */
export type ProfileFieldAudience = "PERMANENT" | "TEMPORARY" | "BOTH";

export const PROFILE_FIELD_TYPE_LABELS: Record<ProfileFieldType, string> = {
  TEXT: "Texto corto",
  TEXTAREA: "Texto largo",
  NUMBER: "Número",
  DATE: "Fecha",
  SELECT: "Lista de opciones",
};

export const PROFILE_FIELD_AUDIENCE_LABELS: Record<ProfileFieldAudience, string> = {
  TEMPORARY: "Delegados temporales",
  PERMANENT: "Delegados permanentes",
  BOTH: "Ambos",
};

export interface ProfileFieldDefinitionDto {
  id: number;
  code: string;
  label: string;
  fieldType: ProfileFieldType;
  required: boolean;
  appliesTo: ProfileFieldAudience;
  options: string[];
  maxLength: number | null;
  displayOrder: number;
  active: boolean;
  /** Ya hay respuestas guardadas: el tipo de campo no se puede cambiar. */
  hasValues: boolean;
}

export interface ProfileFieldDefinitionRequest {
  label: string;
  fieldType: ProfileFieldType;
  required: boolean;
  appliesTo: ProfileFieldAudience;
  options: string[];
  maxLength: number | null;
  displayOrder: number;
  active: boolean;
}

/** Un campo tal como lo ve y llena una persona, con su valor actual. */
export interface ProfileFieldValueDto {
  code: string;
  label: string;
  fieldType: ProfileFieldType;
  required: boolean;
  options: string[];
  maxLength: number | null;
  value: string | null;
}
