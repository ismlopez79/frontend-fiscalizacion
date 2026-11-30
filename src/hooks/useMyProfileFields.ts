import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { profileFieldApi } from "@/api/profileFieldApi";
import { useAuth } from "@/hooks/useAuth";

/**
 * Campos adicionales del perfil propio (GET/PUT /campos-perfil/mios). Compartido entre la
 * seccion que los edita y el aviso de perfil obligatorio, que los cuenta como pendientes.
 */
export function useMyProfileFields() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ["mis-campos-perfil", user?.username ?? ""];

  const query = useQuery({ queryKey, queryFn: profileFieldApi.getMine, enabled: !!user });

  const updateMutation = useMutation({
    mutationFn: profileFieldApi.updateMine,
    onSuccess: (data) => queryClient.setQueryData(queryKey, data),
  });

  return { query, updateMutation };
}
