import { useMemo, useState } from 'react';
import { deriveWorld, initState, validateLevel } from '../core/engine';
import { coordEquals, coordKey } from '../core/grid';
import { solveLevel } from '../core/solver';
import type {
  BlockKind,
  Coord3D,
  Dir,
  LevelDefinition,
  PrismFacing,
  TileType,
  VerticalPrismTilt,
} from '../core/types';

type BrushTool =
  | { kind: 'erase' }
  | { kind: 'tile'; tileType: TileType }
  | { kind: 'emitter' }
  | { kind: 'prism' }
  | { kind: 'splitter' }
  | { kind: 'verticalPrism'; tilt: VerticalPrismTilt }
  | { kind: 'block'; blockKind: BlockKind }
  | { kind: 'playerStart' }
  | { kind: 'goal' };

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
const DIR_ARROWS: Record<Dir, string> = { N: '↑', E: '→', S: '↓', W: '←' };
const FACING_LABELS: Record<PrismFacing, string> = {
  0: 'NE ┐',
  1: 'ES ┘',
  2: 'SW └',
  3: 'WN ┌',
};
const SPLITTER_FACING_LABELS: Record<PrismFacing, string> = {
  0: 'N ↑',
  1: 'E →',
  2: 'S ↓',
  3: 'W ←',
};

interface LevelEditorPanelProps {
  initialLevel: LevelDefinition;
  onPlaytest: (level: LevelDefinition) => void;
}

function cloneLevel(level: LevelDefinition): LevelDefinition {
  const copy = JSON.parse(JSON.stringify(level)) as LevelDefinition;
  if (!copy.splitters) copy.splitters = [];
  if (!copy.verticalPrisms) copy.verticalPrisms = [];
  return copy;
}

export function LevelEditorPanel({ initialLevel, onPlaytest }: LevelEditorPanelProps) {
  const [draft, setDraft] = useState<LevelDefinition>(() => cloneLevel(initialLevel));
  const [activeY, setActiveY] = useState<number>(0);
  const [brush, setBrush] = useState<BrushTool>({ kind: 'tile', tileType: 'solid' });
  const [dirParam, setDirParam] = useState<Dir>('E');
  const [facingParam, setFacingParam] = useState<PrismFacing>(0);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const validation = useMemo(() => validateLevel(draft), [draft]);

  const solver = useMemo(() => {
    if (!validation.valid) return null;
    return solveLevel(draft, 20_000);
  }, [draft, validation.valid]);

  const previewWorld = useMemo(() => {
    try {
      return deriveWorld(draft, initState(draft));
    } catch {
      return null;
    }
  }, [draft]);

  const paintCell = (x: number, y: number, z: number) => {
    const pos: Coord3D = [x, y, z];
    setDraft((prev) => {
      const next = cloneLevel(prev);
      const splitters = next.splitters ?? [];
      next.splitters = splitters;
      const verticalPrisms = next.verticalPrisms ?? [];
      next.verticalPrisms = verticalPrisms;
      const removeAtPos = () => {
        next.tiles = next.tiles.filter((t) => !coordEquals(t.pos, pos));
        next.emitters = next.emitters.filter((e) => !coordEquals(e.pos, pos));
        next.prisms = next.prisms.filter((p) => !coordEquals(p.pos, pos));
        next.splitters = (next.splitters ?? []).filter((s) => !coordEquals(s.pos, pos));
        next.verticalPrisms = (next.verticalPrisms ?? []).filter((v) => !coordEquals(v.pos, pos));
        next.blocks = next.blocks.filter((b) => !coordEquals(b.pos, pos));
      };

      if (brush.kind === 'erase') {
        removeAtPos();
        return next;
      }

      if (brush.kind === 'tile') {
        removeAtPos();
        next.tiles.push(
          brush.tileType === 'stair'
            ? { pos, type: 'stair', climbDir: dirParam }
            : { pos, type: brush.tileType },
        );
        return next;
      }

      if (brush.kind === 'emitter') {
        const existing = next.emitters.find((e) => coordEquals(e.pos, pos));
        if (existing) {
          existing.dir = dirParam;
          return next;
        }
        removeAtPos();
        next.emitters.push({ id: `e${next.emitters.length + 1}_${x}_${y}_${z}`, pos, dir: dirParam });
        return next;
      }

      if (brush.kind === 'prism') {
        const existing = next.prisms.find((p) => coordEquals(p.pos, pos));
        if (existing) {
          existing.facing = ((existing.facing + 1) % 4) as PrismFacing;
          return next;
        }
        removeAtPos();
        next.prisms.push({
          id: `p${next.prisms.length + 1}_${x}_${y}_${z}`,
          pos,
          facing: facingParam,
        });
        return next;
      }

      if (brush.kind === 'splitter') {
        const existing = splitters.find((s) => coordEquals(s.pos, pos));
        if (existing) {
          existing.facing = ((existing.facing + 1) % 4) as PrismFacing;
          return next;
        }
        removeAtPos();
        next.splitters.push({
          id: `s${next.splitters.length + 1}_${x}_${y}_${z}`,
          pos,
          facing: facingParam,
        });
        return next;
      }

      if (brush.kind === 'verticalPrism') {
        const existing = verticalPrisms.find((v) => coordEquals(v.pos, pos));
        if (existing) {
          if (existing.tilt === brush.tilt) {
            existing.facing = ((existing.facing + 1) % 4) as PrismFacing;
          } else {
            existing.tilt = brush.tilt;
          }
          return next;
        }
        removeAtPos();
        next.verticalPrisms.push({
          id: `vp${next.verticalPrisms.length + 1}_${x}_${y}_${z}`,
          pos,
          facing: facingParam,
          tilt: brush.tilt,
        });
        return next;
      }

      if (brush.kind === 'block') {
        removeAtPos();
        const idPrefix = brush.blockKind === 'inkstone' ? 'b' : 'm';
        const base = { id: `${idPrefix}${next.blocks.length + 1}_${x}_${y}_${z}`, pos };
        next.blocks.push(
          brush.blockKind === 'inkstone' ? base : { ...base, kind: brush.blockKind },
        );
        return next;
      }

      if (brush.kind === 'playerStart') {
        next.playerStart = pos;
        return next;
      }

      if (brush.kind === 'goal') {
        next.goal = pos;
        return next;
      }

      return next;
    });
  };

  const handleCopyJson = async () => {
    const json = JSON.stringify(draft, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setCopyFeedback('已复制 JSON');
    } catch {
      setImportText(json);
      setImportOpen(true);
      setCopyFeedback('请从弹窗手动复制');
    }
    setTimeout(() => setCopyFeedback(null), 2000);
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(importText) as LevelDefinition;
      if (!parsed || !Array.isArray(parsed.gridSize) || !Array.isArray(parsed.tiles)) {
        setImportError('JSON 缺少 gridSize 或 tiles 字段');
        return;
      }
      setDraft(parsed);
      setActiveY((y) => Math.min(y, Math.max(0, parsed.gridSize[1] - 1)));
      setImportError(null);
      setImportOpen(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'JSON 解析失败');
    }
  };

  const updateGridDim = (axis: 0 | 1 | 2, delta: number) => {
    setDraft((prev) => {
      const next = cloneLevel(prev);
      const val = Math.max(axis === 1 ? 2 : 3, Math.min(axis === 1 ? 5 : 12, next.gridSize[axis] + delta));
      next.gridSize[axis] = val;
      next.tiles = next.tiles.filter(
        (t) =>
          t.pos[0] < next.gridSize[0] &&
          t.pos[1] < next.gridSize[1] &&
          t.pos[2] < next.gridSize[2],
      );
      next.emitters = next.emitters.filter(
        (e) =>
          e.pos[0] < next.gridSize[0] &&
          e.pos[1] < next.gridSize[1] &&
          e.pos[2] < next.gridSize[2],
      );
      next.prisms = next.prisms.filter(
        (p) =>
          p.pos[0] < next.gridSize[0] &&
          p.pos[1] < next.gridSize[1] &&
          p.pos[2] < next.gridSize[2],
      );
      next.splitters = (next.splitters ?? []).filter(
        (s) =>
          s.pos[0] < next.gridSize[0] &&
          s.pos[1] < next.gridSize[1] &&
          s.pos[2] < next.gridSize[2],
      );
      next.verticalPrisms = (next.verticalPrisms ?? []).filter(
        (v) =>
          v.pos[0] < next.gridSize[0] &&
          v.pos[1] < next.gridSize[1] &&
          v.pos[2] < next.gridSize[2],
      );
      next.blocks = next.blocks.filter(
        (b) =>
          b.pos[0] < next.gridSize[0] &&
          b.pos[1] < next.gridSize[1] &&
          b.pos[2] < next.gridSize[2],
      );
      return next;
    });
    if (axis === 1) {
      setActiveY((y) => Math.min(y, Math.max(0, draft.gridSize[1] + delta - 1)));
    }
  };

  const [gx, gy, gz] = draft.gridSize;
  const tileByKey = new Map(draft.tiles.map((t) => [coordKey(t.pos), t]));
  const emitterByKey = new Map(draft.emitters.map((e) => [coordKey(e.pos), e]));
  const prismByKey = new Map(draft.prisms.map((p) => [coordKey(p.pos), p]));
  const splitterByKey = new Map((draft.splitters ?? []).map((s) => [coordKey(s.pos), s]));
  const verticalPrismByKey = new Map((draft.verticalPrisms ?? []).map((v) => [coordKey(v.pos), v]));
  const blockByKey = new Map(draft.blocks.map((b) => [coordKey(b.pos), b]));

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-3 pb-6">
      {/* Live validation & solver status bar */}
      <div className="rounded-xl border border-[#D8CFC2] bg-[#F8F5EE] p-3 text-xs shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full px-2 py-0.5 font-medium ${
                validation.valid
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-rose-100 text-rose-800'
              }`}
            >
              {validation.valid ? '结构校验通过' : `校验错误 (${validation.errors.length})`}
            </span>
            {solver && (
              <span
                className={`rounded-full px-2 py-0.5 font-medium ${
                  solver.status === 'solvable'
                    ? 'bg-amber-100 text-amber-900'
                    : solver.status === 'unsolvable'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-slate-200 text-slate-700'
                }`}
              >
                {solver.status === 'solvable'
                  ? `可解 · 最优 ${solver.minInteractions} 步 (${solver.visitedStates} 态)`
                  : solver.status === 'unsolvable'
                    ? `无解 (${solver.visitedStates} 态)`
                    : `未知/超预算 (${solver.visitedStates} 态)`}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={handleCopyJson}
              className="rounded-lg border border-[#C7BEB0] bg-white px-2.5 py-1 font-medium text-[#2B303A] active:scale-95"
            >
              {copyFeedback ?? '复制 JSON'}
            </button>
            <button
              type="button"
              onClick={() => {
                setImportText(JSON.stringify(draft, null, 2));
                setImportError(null);
                setImportOpen(true);
              }}
              className="rounded-lg border border-[#C7BEB0] bg-white px-2.5 py-1 font-medium text-[#2B303A] active:scale-95"
            >
              粘贴导入
            </button>
            <button
              type="button"
              disabled={!validation.valid}
              onClick={() => onPlaytest(cloneLevel(draft))}
              className="rounded-lg bg-[#C86D51] px-3 py-1 font-medium text-white disabled:opacity-40 active:scale-95"
            >
              试玩此关
            </button>
          </div>
        </div>

        {!validation.valid && (
          <ul className="mt-2 list-disc space-y-0.5 pl-4 text-rose-700">
            {validation.errors.slice(0, 4).map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Metadata & Grid Size */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#D8CFC2] bg-[#F8F5EE] p-2.5 text-xs">
        <label className="flex items-center gap-1">
          <span className="text-[#6B645A]">关名</span>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="w-24 rounded-md border border-[#D8CFC2] bg-white px-2 py-1 text-[#2B303A]"
          />
        </label>
        <label className="flex items-center gap-1">
          <span className="text-[#6B645A]">三星步</span>
          <input
            type="number"
            min={0}
            value={draft.parMoves}
            onChange={(e) => {
              const parMoves = Math.max(0, Number(e.target.value) || 0);
              setDraft({
                ...draft,
                parMoves,
                expectedMinMoves: Math.min(draft.expectedMinMoves, parMoves),
              });
            }}
            className="w-14 rounded-md border border-[#D8CFC2] bg-white px-2 py-1 text-[#2B303A]"
          />
        </label>
        <div className="ml-auto flex items-center gap-1.5">
          {(['X', 'Y', 'Z'] as const).map((label, axis) => (
            <div key={label} className="flex items-center gap-0.5 rounded-md bg-[#EDE8DF] px-1.5 py-0.5">
              <span className="text-[#6B645A]">{label}:</span>
              <button
                type="button"
                onClick={() => updateGridDim(axis as 0 | 1 | 2, -1)}
                className="px-1 font-bold"
              >
                -
              </button>
              <span className="font-mono font-semibold">{draft.gridSize[axis]}</span>
              <button
                type="button"
                onClick={() => updateGridDim(axis as 0 | 1 | 2, 1)}
                className="px-1 font-bold"
              >
                +
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Brush Palette */}
      <div className="rounded-xl border border-[#D8CFC2] bg-[#F8F5EE] p-2.5 text-xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { label: '石膏 #', tool: { kind: 'tile', tileType: 'solid' } },
              { label: '光藤 L', tool: { kind: 'tile', tileType: 'lightBridge' } },
              { label: '幽影 S', tool: { kind: 'tile', tileType: 'shadowBridge' } },
              { label: '浮台 F', tool: { kind: 'tile', tileType: 'lightLift' } },
              { label: '阶梯 ↗', tool: { kind: 'tile', tileType: 'stair' } },
              { label: '光源 E', tool: { kind: 'emitter' } },
              { label: '棱镜 P', tool: { kind: 'prism' } },
              { label: '分光 T', tool: { kind: 'splitter' } },
              { label: '仰天 V↑', tool: { kind: 'verticalPrism', tilt: 'up' } },
              { label: '俯地 V↓', tool: { kind: 'verticalPrism', tilt: 'down' } },
              { label: '墨玉石 B', tool: { kind: 'block', blockKind: 'inkstone' } },
              { label: '游镜石（/）', tool: { kind: 'block', blockKind: 'mirrorSlash' } },
              { label: '游镜石（\\）', tool: { kind: 'block', blockKind: 'mirrorBackslash' } },
              { label: '起点 @', tool: { kind: 'playerStart' } },
              { label: '终点 G', tool: { kind: 'goal' } },
              { label: '擦除', tool: { kind: 'erase' } },
            ] as Array<{ label: string; tool: BrushTool }>
          ).map((item) => {
            const selected = JSON.stringify(brush) === JSON.stringify(item.tool);
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => setBrush(item.tool)}
                className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                  selected
                    ? 'bg-[#2B303A] text-[#FFF9EC]'
                    : 'border border-[#D8CFC2] bg-white text-[#2B303A]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {(brush.kind === 'emitter' || (brush.kind === 'tile' && brush.tileType === 'stair')) && (
          <div className="mt-2 flex items-center gap-1.5">
            <span className="text-[#6B645A]">朝向：</span>
            {DIRS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirParam(d)}
                className={`rounded-md px-2 py-0.5 font-mono ${
                  dirParam === d ? 'bg-[#C86D51] text-white' : 'bg-[#EDE8DF] text-[#2B303A]'
                }`}
              >
                {d} {DIR_ARROWS[d]}
              </button>
            ))}
          </div>
        )}

        {(brush.kind === 'prism' ||
          brush.kind === 'splitter' ||
          brush.kind === 'verticalPrism') && (
          <div className="mt-2 flex items-center gap-1.5">
            <span className="text-[#6B645A]">
              {brush.kind === 'splitter'
                ? '分光主口：'
                : brush.kind === 'verticalPrism'
                  ? '水平敞口：'
                  : '棱镜开口：'}
            </span>
            {([0, 1, 2, 3] as PrismFacing[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFacingParam(f)}
                className={`rounded-md px-2 py-0.5 font-mono ${
                  facingParam === f ? 'bg-[#4A4238] text-[#7FE7DC]' : 'bg-[#EDE8DF] text-[#2B303A]'
                }`}
              >
                {brush.kind === 'prism' ? FACING_LABELS[f] : SPLITTER_FACING_LABELS[f]}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Layer Selector for Painting */}
      <div className="flex items-center gap-1.5 text-xs">
        <span className="font-medium text-[#6B645A]">编辑层 y：</span>
        {Array.from({ length: gy }, (_, y) => (
          <button
            key={y}
            type="button"
            onClick={() => setActiveY(y)}
            className={`rounded-lg px-3 py-1 font-mono font-medium ${
              activeY === y
                ? 'bg-[#2B303A] text-white'
                : 'border border-[#D8CFC2] bg-[#F8F5EE] text-[#2B303A]'
            }`}
          >
            y = {y}
          </button>
        ))}
        <span className="ml-auto text-[11px] text-[#6B645A]">点击格子涂抹 · 同格再点棱镜/竖镜旋转</span>
      </div>

      {/* Editor Grid */}
      <div className="touch-board overflow-x-auto rounded-2xl border border-[#D8CFC2] bg-[#E3DDD1] p-3">
        <div
          className="mx-auto grid gap-1"
          style={{
            gridTemplateColumns: `repeat(${gx}, minmax(34px, 46px))`,
            width: 'fit-content',
          }}
        >
          {Array.from({ length: gz }, (_, z) =>
            Array.from({ length: gx }, (_, x) => {
              const key = coordKey([x, activeY, z]);
              const belowKey = activeY > 0 ? coordKey([x, activeY - 1, z]) : null;
              const tile = tileByKey.get(key);
              const belowTile = belowKey ? tileByKey.get(belowKey) : undefined;
              const emitter = emitterByKey.get(key);
              const prism = prismByKey.get(key);
              const splitter = splitterByKey.get(key);
              const vPrism = verticalPrismByKey.get(key);
              const block = blockByKey.get(key);
              const isStart = coordEquals(draft.playerStart, [x, activeY, z]);
              const isGoal = coordEquals(draft.goal, [x, activeY, z]);
              const isLit = previewWorld?.litCoords.has(key) ?? false;

              let bg = 'bg-[#ECE6DA] border-[#D3CBBF]';
              let label = '';
              if (tile?.type === 'solid') {
                bg = 'bg-[#D8CFC2] border-[#9E9384]';
                label = '#';
              } else if (tile?.type === 'lightBridge') {
                bg = 'bg-[#F6C667]/60 border-[#8C5A2B] border-dashed';
                label = 'L';
              } else if (tile?.type === 'shadowBridge') {
                bg = 'bg-[#4B5C8F]/50 border-[#2C3A63] border-dashed text-white';
                label = 'S';
              } else if (tile?.type === 'lightLift') {
                bg = 'bg-[#5E6B68] border-[#D8A84E] text-[#EFE8D8]';
                label = 'F';
              } else if (tile?.type === 'stair') {
                bg = 'bg-[#C86D51] border-[#8A442E] text-white';
                label = DIR_ARROWS[tile.climbDir ?? 'E'];
              } else if (belowTile) {
                bg = 'bg-[#F4F1EA]/80 border-[#C7BEB0]';
              }

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => paintCell(x, activeY, z)}
                  title={`(${x},${activeY},${z})`}
                  className={`relative flex aspect-square flex-col items-center justify-center rounded-md border text-xs font-bold transition active:scale-95 ${bg} ${
                    isLit ? 'ring-2 ring-[#F6C667] ring-inset' : ''
                  }`}
                >
                  <span className="pointer-events-none text-[9px] font-normal opacity-45">
                    {x},{z}
                  </span>
                  {emitter && <span className="text-[#8C5A2B]">E{DIR_ARROWS[emitter.dir]}</span>}
                  {prism && (
                    <span className="rounded-xs bg-[#4A4238] px-1 text-[10px] text-[#7FE7DC]">
                      P{prism.facing}
                    </span>
                  )}
                  {splitter && (
                    <span className="rounded-xs bg-[#1E4E54] px-1 text-[10px] text-[#6CE5E8]">
                      T{splitter.facing}
                    </span>
                  )}
                  {vPrism && (
                    <span className="rounded-xs bg-[#3B2D25] px-1 text-[10px] text-[#FFE18C]">
                      {vPrism.tilt === 'up' ? '↑' : '↓'}
                      {vPrism.facing}
                    </span>
                  )}
                  {block && (
                    <span
                      className={`rounded-xs px-1 text-[10px] ${
                        block.kind === 'mirrorSlash' || block.kind === 'mirrorBackslash'
                          ? 'border border-[#8C6F3E] bg-[#E5ECE3] text-[#0E7490]'
                          : 'bg-[#2B303A] text-white'
                      }`}
                    >
                      {block.kind === 'mirrorSlash'
                        ? 'M/'
                        : block.kind === 'mirrorBackslash'
                          ? 'M\\'
                          : 'B'}
                    </span>
                  )}
                  {isStart && <span className="text-[#D97706]">@</span>}
                  {isGoal && <span className="text-[#D95B43]">G</span>}
                  {!emitter &&
                    !prism &&
                    !splitter &&
                    !vPrism &&
                    !block &&
                    !isStart &&
                    !isGoal &&
                    label && <span>{label}</span>}
                </button>
              );
            }),
          )}
        </div>
      </div>

      {/* JSON Import Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B303A]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="导入关卡 JSON"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#D8CFC2] bg-[#F8F5EE] p-4 shadow-xl">
            <h3 className="text-sm font-semibold text-[#2B303A]">粘贴 / 导出关卡 JSON</h3>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              rows={10}
              className="mt-2 w-full rounded-lg border border-[#C7BEB0] bg-white p-2 font-mono text-[11px] text-[#2B303A]"
            />
            {importError && <p className="mt-1 text-xs text-rose-700">{importError}</p>}
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-lg border border-[#C7BEB0] bg-white px-3 py-1.5 text-xs font-medium"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleImportJson}
                className="rounded-lg bg-[#C86D51] px-3 py-1.5 text-xs font-medium text-white"
              >
                导入到编辑器
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
