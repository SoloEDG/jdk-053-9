import type { StackCommand } from '../shared/commands';
import type { StackDocument } from '../shared/document';

export const emptyStack: StackDocument = { frames: [], activeId: null, offsets: {}, regions: [] };

export function stackReducer(stack: StackDocument, command: StackCommand): StackDocument {
  switch (command.type) {
    case 'replace':
      return { ...emptyStack, frames: command.frames, activeId: command.frames[0]?.id ?? null };
    case 'select':
      return { ...stack, activeId: command.id };
    case 'align':
      return { ...stack, offsets: { ...stack.offsets, [command.id]: command.offset } };
    case 'region.add':
      return { ...stack, regions: [...stack.regions, command.region] };
    case 'region.remove':
      return { ...stack, regions: stack.regions.filter(region => region.id !== command.id) };
  }
}
