import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getSubdivisionRollup,
  createParentWithLots,
  addLotChild,
  updateSharedCostsAndAllocation,
  cloneParentDocsToLot,
  type AllocationBasis,
  type SharedSiteCostItem,
  type LotChildSummary,
  type SubdivisionRollup,
} from "@/lib/project-lots.functions";

export type {
  AllocationBasis,
  SharedSiteCostItem,
  LotChildSummary,
  SubdivisionRollup,
};

export function useSubdivisionRollup(projectId?: string | null) {
  return useQuery({
    queryKey: ["subdivision-rollup", projectId],
    queryFn: () => (projectId ? getSubdivisionRollup({ data: { projectId } }) : null),
    enabled: Boolean(projectId),
  });
}

export function useSubdivisionMutations(parentProjectId: string) {
  const qc = useQueryClient();

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["subdivision-rollup", parentProjectId] });
    qc.invalidateQueries({ queryKey: ["projects"] });
    qc.invalidateQueries({ queryKey: ["project", parentProjectId] });
  };

  const createParent = useMutation({
    mutationFn: (params: Parameters<typeof createParentWithLots>[0]["data"]) =>
      createParentWithLots({ data: params }),
    onSuccess: invalidate,
  });

  const addLot = useMutation({
    mutationFn: (params: Omit<Parameters<typeof addLotChild>[0]["data"], "parentProjectId">) =>
      addLotChild({ data: { ...params, parentProjectId } }),
    onSuccess: invalidate,
  });

  const updateAllocations = useMutation({
    mutationFn: (params: Omit<Parameters<typeof updateSharedCostsAndAllocation>[0]["data"], "parentProjectId">) =>
      updateSharedCostsAndAllocation({ data: { ...params, parentProjectId } }),
    onSuccess: invalidate,
  });

  const cloneDocs = useMutation({
    mutationFn: (lotProjectId: string) =>
      cloneParentDocsToLot({ data: { parentProjectId, lotProjectId } }),
    onSuccess: invalidate,
  });

  return {
    createParent,
    addLot,
    updateAllocations,
    cloneDocs,
  };
}
