import type { LevelDefinition } from '../core/types';
import level01Data from './level01.json';
import level02Data from './level02.json';
import level03Data from './level03.json';
import level04Data from './level04.json';
import level05Data from './level05.json';

export const LEVELS: readonly LevelDefinition[] = [
  level01Data as unknown as LevelDefinition,
  level02Data as unknown as LevelDefinition,
  level03Data as unknown as LevelDefinition,
  level04Data as unknown as LevelDefinition,
  level05Data as unknown as LevelDefinition,
];

export function getLevelById(id: string): LevelDefinition | undefined {
  return LEVELS.find((l) => l.id === id);
}
