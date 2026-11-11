import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  getEstimateLock,
  listChangeOrders,
  lockEstimate,
  unlockEstimate,
  createChangeOrder,
  approveChangeOrder,
  rejectChangeOrder,
  computeBudgetTotals,
  getItemCost,
  type ChangeOrder,
  type EstimateLockState,
} from "@/lib/change-orders.functions";

export type { ChangeOrder, EstimateLockState };
export { computeBudgetTotals, getItemCost };

export function useEstimateLock(estimateId: string) {
  return useQuery({
    queryKey: ["estimate-lock", estimateId],
    queryFn: () => getEstimateLock({ data: { estimateId } }),
    enabled: !!estimateId,
  });
}

export function useChangeOrders(estimateId: string) {
  return useQuery({
    queryKey: ["change-orders", estimateId],
    queryFn: () => listChangeOrders({ data: { estimateId } }),
    enabled: !!estimateId,
    select: (d) => d.changeOrders,
  });
}

export function useLockActions(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["estimate-lock", estimateId] });
    qc.invalidateQueries({ queryKey: ["change-orders", estimateId] });
  };

  const lock = useMutation({
    mutationFn: () => lockEstimate({ data: { estimateId } }),
    onSuccess: invalidate,
  });

  const unlock = useMutation({
    mutationFn: () => unlockEstimate({ data: { estimateId } }),
    onSuccess: invalidate,
  });

  return { lock, unlock };
}

export function useChangeOrderActions(estimateId: string) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: ["change-orders", estimateId] });

  const create = useMutation({
    mutationFn: (params: Parameters<typeof createChangeOrder>[0]["data"]) =>
      createChangeOrder({ data: params }),
    onSuccess: invalidate,
  });

  const approve = useMutation({
    mutationFn: (coId: string) => approveChangeOrder({ data: { estimateId, coId } }),
    onSuccess: invalidate,
  });

  const reject = useMutation({
    mutationFn: ({ coId, reason }: { coId: string; reason?: string }) =>
      rejectChangeOrder({ data: { estimateId, coId, reason } }),
    onSuccess: invalidate,
  });

  return { create, approve, reject };
}
