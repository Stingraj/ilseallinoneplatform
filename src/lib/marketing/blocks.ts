import type { Block } from './types.ts';

/** Moving blocks around a design. A place is the design itself ("root") or one column ("<block id>:<number>"). */
export const ROOT = 'root';
export interface Place { container: string; index: number }

export function childrenOf(blocks: Block[], container: string): Block[] {
  if (container === ROOT) return blocks;
  const [id, column] = container.split(':');
  return findBlock(blocks, id)?.columns?.[Number(column)] ?? [];
}
export function findBlock(blocks: Block[], id: string): Block | null {
  for (const b of blocks) {
    if (b.id === id) return b;
    for (const column of b.columns ?? []) { const hit = findBlock(column, id); if (hit) return hit; }
  }
  return null;
}
export function placeOf(blocks: Block[], id: string): Place | null {
  const index = blocks.findIndex((b) => b.id === id);
  if (index >= 0) return { container: ROOT, index };
  for (const b of blocks) for (const [i, column] of (b.columns ?? []).entries()) { const at = column.findIndex((x) => x.id === id); if (at >= 0) return { container: `${b.id}:${i}`, index: at }; }
  return null;
}
function change(blocks: Block[], container: string, edit: (list: Block[]) => Block[]): Block[] {
  if (container === ROOT) return edit(blocks);
  const [id, column] = container.split(':');
  return blocks.map((b) => (b.id === id ? { ...b, columns: b.columns?.map((list, i) => (i === Number(column) ? edit(list) : list)) } : b));
}
export function replaceBlock(blocks: Block[], id: string, edit: (block: Block) => Block): Block[] {
  return blocks.map((b) => (b.id === id ? edit(b) : b.columns ? { ...b, columns: b.columns.map((list) => replaceBlock(list, id, edit)) } : b));
}
export function removeBlock(blocks: Block[], id: string): Block[] {
  return blocks.filter((b) => b.id !== id).map((b) => (b.columns ? { ...b, columns: b.columns.map((list) => list.filter((x) => x.id !== id)) } : b));
}
/** Columns do not go inside columns: mail programs cannot show that reliably. */
export const fits = (block: Pick<Block, 'type'>, container: string) => container === ROOT || block.type !== 'columns';
export function insertBlock(blocks: Block[], place: Place, block: Block): Block[] {
  if (!fits(block, place.container)) return blocks;
  return change(blocks, place.container, (list) => [...list.slice(0, place.index), block, ...list.slice(place.index)]);
}
/** "index" is the position in the list as it looks now, before the block is taken out. */
export function moveBlock(blocks: Block[], id: string, to: Place): Block[] {
  const from = placeOf(blocks, id);
  const block = findBlock(blocks, id);
  if (!from || !block || !fits(block, to.container) || to.container.startsWith(`${id}:`)) return blocks;
  const index = from.container === to.container && from.index < to.index ? to.index - 1 : to.index;
  if (from.container === to.container && from.index === index) return blocks;
  return insertBlock(removeBlock(blocks, id), { container: to.container, index }, block);
}
