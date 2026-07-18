import { RepairPlanSchema, type DesignIR, type DesignNode, type QaReport, type RepairPlan } from "@fte/contracts";

export function planLocalRepair(report: QaReport, design: DesignIR): RepairPlan {
  const desktop = report.viewports.find((viewport) => viewport.width === design.breakpoints.desktop)
    ?? report.viewports.find((viewport) => viewport.width === 1440)
    ?? report.viewports[0];
  if (!desktop) {
    return RepairPlanSchema.parse({ changes: [], expectedImprovement: 0, summary: "No viewport evidence was available." });
  }

  const nodes = indexBySourceNodeId(design);
  const changes: RepairPlan["changes"] = [];
  const seen = new Set<string>();
  const mismatches = desktop.geometryMismatches
    .filter((mismatch) => !mismatch.passing && mismatch.actual && mismatch.edgeErrors)
    .sort((a, b) => (b.maxEdgeError ?? 0) - (a.maxEdgeError ?? 0));

  for (const mismatch of mismatches) {
    if (changes.length >= 12 || !mismatch.actual || !mismatch.edgeErrors) break;
    const node = nodes.get(mismatch.sourceNodeId);
    if (!node) continue;

    const widthError = Math.abs(mismatch.actual.width - mismatch.expected.width);
    if (widthError > 6) {
      addChange(changes, seen, {
        nodeId: node.id,
        property: "width",
        device: "desktop",
        value: `${round(mismatch.expected.width)}px`,
        reason: `Mapped width differs by ${round(widthError)}px; use the authoritative Figma width.`
      });
    }

    const heightError = Math.abs(mismatch.actual.height - mismatch.expected.height);
    if ((node.kind === "section" || node.kind === "container") && heightError > 6) {
      addChange(changes, seen, {
        nodeId: node.id,
        property: "minHeight",
        device: "desktop",
        value: `${round(mismatch.expected.height)}px`,
        reason: `Mapped container height differs by ${round(heightError)}px; use the authoritative Figma height.`
      });
    }
  }

  const repairable = Math.max(1, mismatches.length);
  return RepairPlanSchema.parse({
    changes,
    expectedImprovement: Math.min(0.8, changes.length / repairable * 0.35),
    summary: changes.length
      ? `Deterministic repair targets ${new Set(changes.map((change) => change.nodeId)).size} failing mapped nodes. It changes dimensions only and leaves passing nodes untouched.`
      : "No conservative dimension-only repair could be derived. Review the generated handoff before making a manual DesignIR adjustment."
  });
}

function indexBySourceNodeId(design: DesignIR): Map<string, DesignNode> {
  const result = new Map<string, DesignNode>();
  const visit = (node: DesignNode): void => {
    result.set(node.sourceNodeId, node);
    node.children.forEach(visit);
  };
  design.sections.forEach(visit);
  return result;
}

function addChange(
  changes: RepairPlan["changes"],
  seen: Set<string>,
  change: RepairPlan["changes"][number]
): void {
  const key = `${change.nodeId}:${change.property}:${change.device}`;
  if (seen.has(key)) return;
  seen.add(key);
  changes.push(change);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
