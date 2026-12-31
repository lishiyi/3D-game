import type { LevelDefinition } from '../core/types';
import level01Data from './level01.json';
import level02Data from './level02.json';
import level03Data from './level03.json';
import level04Data from './level04.json';
import level05Data from './level05.json';
import level06Data from './level06.json';
import level07Data from './level07.json';
import level08Data from './level08.json';
import level09Data from './level09.json';
import level10Data from './level10.json';
import level11Data from './level11.json';
import level12Data from './level12.json';
import level13Data from './level13.json';
import level14Data from './level14.json';
import level15Data from './level15.json';
import level16Data from './level16.json';
import level17Data from './level17.json';
import level18Data from './level18.json';
import level19Data from './level19.json';
import level20Data from './level20.json';
import level21Data from './level21.json';
import level22Data from './level22.json';
import level23Data from './level23.json';
import level24Data from './level24.json';
import level25Data from './level25.json';
import level26Data from './level26.json';
import level27Data from './level27.json';
import level28Data from './level28.json';
import level29Data from './level29.json';
import level30Data from './level30.json';
import level31Data from './level31.json';
import level32Data from './level32.json';
import level33Data from './level33.json';
import level34Data from './level34.json';
import level35Data from './level35.json';
import level36Data from './level36.json';
import level37Data from './level37.json';
import levelEaData from './levelEa.json';
import levelEbData from './levelEb.json';
import levelEcData from './levelEc.json';

export const FINALE_LEVEL_IDS = ['levelEa', 'levelEb', 'levelEc'] as const;
export type FinaleLevelId = (typeof FINALE_LEVEL_IDS)[number];
export const GRAND_FINALE_LEVEL_ID: FinaleLevelId = 'levelEc';

export const LEVELS: readonly LevelDefinition[] = [
  level01Data as unknown as LevelDefinition,
  level02Data as unknown as LevelDefinition,
  level03Data as unknown as LevelDefinition,
  level04Data as unknown as LevelDefinition,
  level05Data as unknown as LevelDefinition,
  level06Data as unknown as LevelDefinition,
  level07Data as unknown as LevelDefinition,
  level08Data as unknown as LevelDefinition,
  level09Data as unknown as LevelDefinition,
  level10Data as unknown as LevelDefinition,
  level11Data as unknown as LevelDefinition,
  level12Data as unknown as LevelDefinition,
  level13Data as unknown as LevelDefinition,
  level14Data as unknown as LevelDefinition,
  level15Data as unknown as LevelDefinition,
  level16Data as unknown as LevelDefinition,
  level17Data as unknown as LevelDefinition,
  level18Data as unknown as LevelDefinition,
  level19Data as unknown as LevelDefinition,
  level20Data as unknown as LevelDefinition,
  level21Data as unknown as LevelDefinition,
  level22Data as unknown as LevelDefinition,
  level23Data as unknown as LevelDefinition,
  level24Data as unknown as LevelDefinition,
  level25Data as unknown as LevelDefinition,
  level26Data as unknown as LevelDefinition,
  level27Data as unknown as LevelDefinition,
  level28Data as unknown as LevelDefinition,
  level29Data as unknown as LevelDefinition,
  level30Data as unknown as LevelDefinition,
  level31Data as unknown as LevelDefinition,
  level32Data as unknown as LevelDefinition,
  level33Data as unknown as LevelDefinition,
  level34Data as unknown as LevelDefinition,
  level35Data as unknown as LevelDefinition,
  level36Data as unknown as LevelDefinition,
  level37Data as unknown as LevelDefinition,
  levelEaData as unknown as LevelDefinition,
  levelEbData as unknown as LevelDefinition,
  levelEcData as unknown as LevelDefinition,
];

export function getLevelById(id: string): LevelDefinition | undefined {
  return LEVELS.find((l) => l.id === id);
}
