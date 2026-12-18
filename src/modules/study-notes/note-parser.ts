import type { StudyNoteBlockDTO, StudyNoteBlockType, StudyNotePointDTO } from "./types";

const POINT_START_RE = /^\s*(?:point\s+)?(\d+)\s*[.):-]\s+(.*)$/i;
const BLOCK_LABEL_RE =
  /^\s*(reaction(?:\s+equation)?|chemical\s+equation|equation|formula|worked\s+example|example|explanation|note)\s*:\s*(.*)$/i;
const SUBHEADING_RE = /^\s*#{2,4}\s+(.+)$/;
const BULLET_RE = /^\s*[-*•]\s+(.+)$/;

function mapHeaderToBlockType(rawHeader: string): { type: StudyNoteBlockType; defaultLabel: string } {
  const lower = rawHeader.toLowerCase().trim();
  if (lower.includes("reaction") || lower.includes("chemical")) {
    return { type: "REACTION", defaultLabel: "Reaction" };
  }
  if (lower.includes("equation") || lower.includes("formula")) {
    return { type: "EQUATION", defaultLabel: "Equation" };
  }
  if (lower.includes("example")) {
    return { type: "WORKED_EXAMPLE", defaultLabel: "Worked Example" };
  }
  return { type: "EXPLANATION", defaultLabel: "Explanation" };
}

/**
 * Parses formatted academic text containing numbered points and optional supporting blocks
 * (Reaction:, Equation:, Explanation:, Example:, bullet items, subheadings) into structured points.
 */
export function parseStructuredNotesText(rawText: string): StudyNotePointDTO[] {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const points: StudyNotePointDTO[] = [];

  let currentPoint: StudyNotePointDTO | null = null;
  let activeBlock: StudyNoteBlockDTO | null = null;

  function flushBlock() {
    if (!currentPoint || !activeBlock) return;
    const trimmedContent = activeBlock.content.trim();
    const hasItems = (activeBlock.metadata?.items?.length ?? 0) > 0;
    if (trimmedContent || hasItems) {
      activeBlock.content = trimmedContent;
      activeBlock.position = currentPoint.blocks.length + 1;
      currentPoint.blocks.push(activeBlock);
    }
    activeBlock = null;
  }

  function flushPoint() {
    flushBlock();
    if (!currentPoint) return;
    currentPoint.statement = currentPoint.statement.trim();
    if (currentPoint.statement || currentPoint.blocks.length > 0) {
      currentPoint.position = points.length + 1;
      points.push(currentPoint);
    }
    currentPoint = null;
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (!trimmed) {
      if (activeBlock && activeBlock.type !== "BULLET_LIST" && activeBlock.content.trim()) {
        activeBlock.content += "\n";
      }
      continue;
    }

    const ptMatch = rawLine.match(POINT_START_RE);
    if (ptMatch) {
      flushPoint();
      currentPoint = {
        position: points.length + 1,
        statement: ptMatch[2]?.trim() ?? "",
        blocks: [],
      };
      continue;
    }

    // If text starts without an explicit "1.", create the first point automatically
    if (!currentPoint) {
      currentPoint = {
        position: points.length + 1,
        statement: trimmed,
        blocks: [],
      };
      continue;
    }

    const labelMatch = rawLine.match(BLOCK_LABEL_RE);
    if (labelMatch) {
      flushBlock();
      const mapped = mapHeaderToBlockType(labelMatch[1] ?? "Explanation");
      activeBlock = {
        position: currentPoint.blocks.length + 1,
        type: mapped.type,
        label: mapped.defaultLabel,
        content: labelMatch[2]?.trim() ?? "",
      };
      continue;
    }

    const subMatch = rawLine.match(SUBHEADING_RE);
    if (subMatch) {
      flushBlock();
      currentPoint.blocks.push({
        position: currentPoint.blocks.length + 1,
        type: "SUBHEADING",
        label: null,
        content: subMatch[1]?.trim() ?? "",
      });
      continue;
    }

    const bulletMatch = rawLine.match(BULLET_RE);
    if (bulletMatch) {
      const itemText = bulletMatch[1]?.trim() ?? "";
      if (activeBlock?.type === "BULLET_LIST") {
        activeBlock.metadata = {
          ...activeBlock.metadata,
          items: [...(activeBlock.metadata?.items ?? []), itemText],
        };
      } else {
        flushBlock();
        activeBlock = {
          position: currentPoint.blocks.length + 1,
          type: "BULLET_LIST",
          label: null,
          content: "",
          metadata: { items: [itemText] },
        };
      }
      continue;
    }

    // Detect standalone chemical reaction line (contains -> or <=> or → or ⇌ with chemical tokens)
    const looksLikeReaction =
      !activeBlock &&
      (/(?:->|<=>|→|⇌)/.test(trimmed) && /[A-Z][a-z]?\d*/.test(trimmed));

    if (looksLikeReaction) {
      currentPoint.blocks.push({
        position: currentPoint.blocks.length + 1,
        type: "REACTION",
        label: "Reaction",
        content: trimmed,
      });
      continue;
    }

    if (activeBlock) {
      if (activeBlock.type === "BULLET_LIST") {
        flushBlock();
        activeBlock = {
          position: currentPoint.blocks.length + 1,
          type: "EXPLANATION",
          label: null,
          content: trimmed,
        };
      } else {
        activeBlock.content = activeBlock.content
          ? `${activeBlock.content}\n${trimmed}`
          : trimmed;
      }
    } else {
      // Additional paragraph beneath a point becomes an explanation block
      activeBlock = {
        position: currentPoint.blocks.length + 1,
        type: "EXPLANATION",
        label: null,
        content: trimmed,
      };
    }
  }

  flushPoint();
  return points;
}
