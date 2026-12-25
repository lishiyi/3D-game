import type { LevelDefinition } from '../core/types';
import level01Data from './level01.json';
import level02Data from './level02.json';
import level03Data from './level03.json';

export const LEVELS: readonly LevelDefinition[] = [
  level01Data as unknown as LevelDefinition,
  level02Data as unknown as LevelDefinition,
  level03Data as unknown as LevelDefinition,
];

export function getLevelById(id: string): LevelDefinition | undefined {
  return LEVELS.find((l) => l.id === id);
}
