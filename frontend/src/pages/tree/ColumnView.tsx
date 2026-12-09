import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { User } from '../../types';
import { useFamilyMembers } from '../../hooks/useFamilyMembers';
import { useUserRole } from '../../hooks/useUserRole';
import MemberPanel from '../../components/MemberPanel';
import { InlineNotice } from '../../components/Feedback';
import { CNode, buildForest, descCount, genShort, rankMark, usePanZoom } from './shared';
import { readIdSet, useTreeUrlState } from './urlState';
import { useElderMode } from '../../hooks/useElderMode';
import TreeExportMenu from '../../components/TreeExportMenu';

interface ColumnViewProps {
  user: User | null;
}

/* 横排世系：每列一世、左起向右吊线；男性名前带圈排行，妻/婿另列一行。几何随大字模式缩放 */
const ColumnView: React.FC<ColumnViewProps> = ({ user }) => {
  const { members, loading, error, generationChars, refresh } = useFamilyMembers(user?.id);
  const { canEditContent } = useUserRole(user);
  const { scale } = useElderMode();
  const geo = useMemo(() => {
    const CW = 168 * scale, CH = 36 * scale, ROW = 56 * scale, COLW = 196 * scale;
    const PADX = 24 * scale, PADTOP = 48 * scale, PADBOTTOM = 16 * scale;
    return { CW, CH, ROW, COLW, PADX, PADTOP, PADBOTTOM, GUTTER: (COLW - CW) / 2 };
  }, [scale]);
  const { CW, CH, ROW, COLW, PADX, PADTOP, PADBOTTOM, GUTTER } = geo;
  const location = useLocation();
  const initialQuery = new URLSearchParams(location.search);
  const [collapsed, setCollapsed] = useState<Set<number>>(() => readIdSet(initialQuery.get('collapsed')));
  const [term, setTerm] = useState(initialQuery.get('q') || '');
  const [panel, setPanel] = useState<{ id: number; spouse: boolean } | null>(null);
  const initRef = useRef(false);
  const pendingFocus = useRef<number | null>(null);

  const placed = useMemo(() => {
    const roots = buildForest(members);
    const byId = new Map<number, CNode>();
    const collect = (n: CNode) => { byId.set(n.id, n); n.children.forEach(collect); };
    roots.forEach(collect);
    const gens = [...new Set(members.map(m => m.generation || 1))].sort((a, b) => a - b);
    const minGen = gens[0] ?? 1;
    const pos = new Map<number, { col: number; y: number }>();
    let leaf = 0;
    const walk = (n: CNode): number => {
      const kids = collapsed.has(n.id) ? [] : n.children;
      let y: number;
      if (kids.length) {
        const ys = kids.map(walk);
        y = (ys[0] + ys[ys.length - 1]) / 2;
      } else {
        y = leaf * ROW;
        leaf += 1;
      }
      pos.set(n.id, { col: (n.generation || 1) - minGen, y });
      return y;
    };
    roots.forEach(walk);
    return {
      roots, byId, pos, gens,
      worldW: PADX * 2 + Math.max(0, gens.length - 1) * COLW + CW,
      worldH: PADTOP + leaf * ROW + PADBOTTOM,
    };
  }, [members, collapsed, CW, ROW, COLW, PADX, PADTOP, PADBOTTOM]);
  const placedRef = useRef(placed);
  placedRef.current = placed;

  const visible = useMemo(() => {
    const out: CNode[] = [];
    const walk = (n: CNode) => { out.push(n); if (!collapsed.has(n.id)) n.children.forEach(walk); };
    placed.roots.forEach(walk);
    return out;
  }, [placed, collapsed]);

  const getSize = useCallback(() => ({ w: placedRef.current.worldW, h: placedRef.current.worldH }), []);
  const { view, setView, anim, dragging, viewportRef, zoomAt, centerOn, fit, onMouseDown } = usePanZoom(getSize, !loading && members.length > 0);

  const colX = (col: number) => PADX + col * COLW;
  const centerY = (id: number) => PADTOP + (placed.pos.get(id)?.y ?? 0) + ROW / 2;
  const charOf = (gen: number) => generationChars.find(c => c.generation === gen)?.char || '';

  const q = term.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!q) return [] as { n: CNode; spouse: boolean }[];
    const out: { n: CNode; spouse: boolean }[] = [];
    for (const n of placed.byId.values()) {
      if (n.name.toLowerCase().includes(q)) out.push({ n, spouse: false });
      if (n.spouse_name?.toLowerCase().includes(q)) out.push({ n, spouse: true });
    }
    return out;
  }, [placed.byId, q]);

  const focusParam = new URLSearchParams(location.search).get('focus');
  const focusId = focusParam ? Number(focusParam) : null;
  useEffect(() => {
    if (initRef.current || !placed.roots.length) return;
    const vp = viewportRef.current;
    if (!vp) return;
    initRef.current = true;
    const target = focusId ? placed.byId.get(focusId) : undefined;
    if (target) {
      centerOn(colX(placed.pos.get(target.id)!.col) + CW / 2, centerY(target.id), 0);
      setPanel({ id: target.id, spouse: false });
      return;
    }
    /* 初开落在始祖一行：图高远大于视口，停在顶部会只见叶子 */
    const root = placed.roots[0];
    setView({ s: 1, x: 16 - colX(placed.pos.get(root.id)!.col), y: vp.clientHeight / 2 - centerY(root.id) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);

  /* 折叠/展开后布局高度剧变：重定位到操作节点 */
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    pendingFocus.current = null;
    const p = placed.pos.get(id);
    if (!p) return;
    centerOn(colX(p.col) + CW / 2, centerY(id), 0.7);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleFold = useCallback((id: number) => {
    pendingFocus.current = id;
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const collapseAllNodes = useCallback(() => {
    const ids = new Set<number>();
    placedRef.current.byId.forEach(n => { if (n.children.length) ids.add(n.id); });
    pendingFocus.current = placedRef.current.roots[0]?.id ?? null;
    setCollapsed(ids);
  }, []);
  const expandAllNodes = useCallback(() => {
    pendingFocus.current = placedRef.current.roots[0]?.id ?? null;
    setCollapsed(new Set());
  }, []);

  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || !hits.length) return;
    const hit = hits[0];
    const path = new Set<number>();
    let current: CNode | undefined = hit.n;
    while (current) {
      path.add(current.id);
      current = current.parent_id ? placedRef.current.byId.get(current.parent_id) : undefined;
    }
    pendingFocus.current = hit.n.id;
    setCollapsed(previous => new Set([...previous].filter(id => !path.has(id))));
    setPanel({ id: hit.n.id, spouse: hit.spouse });
  };

  const lines = useMemo(() => {
    const ds: string[] = [];
    for (const n of visible) {
      if (collapsed.has(n.id) || !n.children.length) continue;
      const p = placed.pos.get(n.id)!;
      const px = colX(p.col) + CW;
      const py = centerY(n.id);
      const bus = px + GUTTER;
      const kids = n.children;
      ds.push(`M ${px} ${py} L ${bus} ${py}`);
      ds.push(`M ${bus} ${centerY(kids[0].id)} L ${bus} ${centerY(kids[kids.length - 1].id)}`);
      for (const k of kids) ds.push(`M ${bus} ${centerY(k.id)} L ${colX(placed.pos.get(k.id)!.col)} ${centerY(k.id)}`);
    }
    return ds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, collapsed, placed]);

  useTreeUrlState({ rootId: null, collapsed, term, focusId: panel?.id });

  const panelNode = panel ? placed.byId.get(panel.id) : undefined;

  if (loading) {
    return (
      <div className="tc-root items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-cinnabar-600"></div>
      </div>
    );
  }

  return (
    <div className="tc-root cv-root">
      <div className="tc-bar">
        <span className="tc-stats">{members.length} 人 · 每列一世 · 左起向右</span>
        <div className="tc-search">
          <input type="text" placeholder="搜索姓名，回车定位" value={term}
            onChange={e => setTerm(e.target.value)} onKeyDown={onSearchKey} />
          <span className="tc-hitcount">{q ? `${hits.length} 人` : ''}</span>
        </div>
        <div className="tc-ctl">
          <button title="缩小" onClick={() => {
            const vp = viewportRef.current;
            if (vp) zoomAt(vp.clientWidth / 2, vp.clientHeight / 2, 0.83);
          }}>−</button>
          <span className="tc-zoom">{Math.round(view.s * 100)}%</span>
          <button title="放大" onClick={() => {
            const vp = viewportRef.current;
            if (vp) zoomAt(vp.clientWidth / 2, vp.clientHeight / 2, 1.2);
          }}>＋</button>
          <button onClick={fit}>适应全图</button>
          <button onClick={collapseAllNodes}>全部折叠</button>
          <button onClick={expandAllNodes}>全部展开</button>
        </div>
      </div>

      <div className="tc-bar2">
        <span>导出与当前横排视图同布局、同配色</span>
        <TreeExportMenu mode="column" members={members} generationChars={generationChars}
          rootMemberId={null} collapsedIds={collapsed} showSpouse showNotes />
      </div>

      {error && <div className="px-4 py-2"><InlineNotice message={error} onRetry={() => void refresh()} /></div>}

      {members.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-slate-500">暂无家谱数据</div>
      ) : (
        <div ref={viewportRef} className={`tc-viewport${dragging ? ' dragging' : ''}`} onMouseDown={onMouseDown}>
          <div className={`tc-world${anim ? ' anim' : ''}`}
            style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.s})` }}>
            <svg className="tc-lines" width={placed.worldW} height={placed.worldH}>
              {Array.from({ length: placed.gens.length + 1 }, (_, i) => (
                <line key={`sep${i}`} x1={colX(i) - GUTTER} y1={0} x2={colX(i) - GUTTER} y2={placed.worldH} className="cv-sep" />
              ))}
              {placed.gens.map((gen, i) => (
                <g key={`head${gen}`}>
                  <text x={colX(i) + CW / 2} y={18} textAnchor="middle" className="cv-head-gen">{genShort(gen)}</text>
                  <text x={colX(i) + CW / 2} y={34} textAnchor="middle" className="cv-head-char">{charOf(gen) ? `${charOf(gen)}字辈` : '字辈待考'}</text>
                </g>
              ))}
              {lines.map((d, i) => <path key={`l${i}`} d={d} className="cv-line" />)}
            </svg>
            <div className="tc-cards">
              {visible.map(n => {
                const p = placed.pos.get(n.id)!;
                const rank = n.sibling_rank || n.family_rank || 0;
                const male = n.gender === 'male';
                const isCollapsed = collapsed.has(n.id);
                const hitM = !!q && n.name.toLowerCase().includes(q);
                const selM = panel?.id === n.id && !panel.spouse;
                const hitS = !!q && !!n.spouse_name?.toLowerCase().includes(q);
                const selS = panel?.id === n.id && panel.spouse;
                return (
                  <div key={n.id} className="cv-node" data-stop-pan
                    style={{ left: colX(p.col), top: centerY(n.id) - CH / 2, width: CW, height: CH }}>
                    <button type="button" className={`cv-name${hitM ? ' hit' : ''}${selM ? ' selected' : ''}`}
                      aria-label={`查看${n.name}详情`} onClick={() => setPanel({ id: n.id, spouse: false })}>
                      {male && rank ? <span className="cv-rank">{rankMark(rank)}</span> : null}
                      {n.name}
                    </button>
                    {n.spouse_name && (
                      <button type="button" className={`cv-spouse${hitS ? ' hit' : ''}${selS ? ' selected' : ''}`}
                        aria-label={`查看${n.spouse_name}详情`} onClick={() => setPanel({ id: n.id, spouse: true })}>
                        ({male ? '妻' : '婿'}) {n.spouse_name}
                      </button>
                    )}
                    {n.children.length > 0 && (
                      <button className={`tc-fold cv-fold${isCollapsed ? ' closed' : ''}`}
                        title={isCollapsed ? '展开此代' : '折叠此代'}
                        onClick={e => { e.stopPropagation(); toggleFold(n.id); }}>
                        {isCollapsed ? `+${descCount(n)}` : '−'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="tc-hint">拖拽平移 · 滚轮缩放 · 点击姓名/妻婿看详情 · 圆钮折此代</div>
        </div>
      )}

      {panelNode && (
        <MemberPanel node={panelNode} isSpouse={panel!.spouse} collapsed={collapsed.has(panelNode.id)}
          user={user} canEdit={canEditContent}
          onClose={() => setPanel(null)}
          onCenter={() => centerOn(colX(placed.pos.get(panelNode.id)!.col) + CW / 2, centerY(panelNode.id), 0)}
          onFold={() => toggleFold(panelNode.id)} />
      )}
    </div>
  );
};

export default ColumnView;