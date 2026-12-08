import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { User } from '../../types';
import { useFamilyMembers } from '../../hooks/useFamilyMembers';
import { useUserRole } from '../../hooks/useUserRole';
import MemberPanel from '../../components/MemberPanel';
import TreeExportMenu from '../../components/TreeExportMenu';
import { InlineNotice } from '../../components/Feedback';
import { CNode, buildForest, descCount, usePanZoom, viewportBounds, intersectsViewport } from './shared';
import { readIdSet, readPositiveId, useTreeUrlState } from './urlState';

interface FanViewProps {
  user: User | null;
}

interface Sector {
  n: CNode;
  a0: number;
  a1: number;
  depth: number;
}

interface Band extends Sector {
  spouse: boolean;
}

const TAU = Math.PI * 2;
const FILL: Record<string, string> = { male: '#E4EDFB', female: '#FBE4EE', other: '#DEEDEA' };
const BAND = 16;   // 配偶"婚环"带厚度
const GAPR = 6;    // 环间留白

/* 扇形谱图：始祖为圆心、世代为环；配偶不再切走角度，而是环抱成员弧外侧的"婚环"带 */
const FanView: React.FC<FanViewProps> = ({ user }) => {
  const { members, generationChars, loading, error, refresh } = useFamilyMembers(user?.id);
  const { canEditContent } = useUserRole(user);
  const location = useLocation();
  const initialQuery = new URLSearchParams(location.search);
  const [collapsed, setCollapsed] = useState<Set<number>>(() => readIdSet(initialQuery.get('collapsed')));
  const [rootId, setRootId] = useState<number | null>(() => readPositiveId(initialQuery.get('root')));
  const [ringW, setRingW] = useState(76);
  const [innerR, setInnerR] = useState(72);
  const [showSpouse, setShowSpouse] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [term, setTerm] = useState(initialQuery.get('q') || '');
  const [panel, setPanel] = useState<{ id: number; spouse: boolean } | null>(null);
  const initRef = useRef(false);
  const pendingFocus = useRef<{ id: number; spouse: boolean } | null>(null);

  const forest = useMemo(() => buildForest(members), [members]);
  const byId = useMemo(() => {
    const m = new Map<number, CNode>();
    const walk = (n: CNode) => { m.set(n.id, n); n.children.forEach(walk); };
    forest.forEach(walk);
    return m;
  }, [forest]);
  const root = (rootId && byId.get(rootId)) || forest[0];

  const pitch = ringW + (showSpouse ? BAND + GAPR : GAPR);
  const ring = useCallback((d: number) => ({
    ri: innerR + (d - 1) * pitch,
    ro: innerR + (d - 1) * pitch + ringW
  }), [innerR, pitch, ringW]);
  const bandOf = useCallback((d: number) => d === 0
    ? { ri: innerR - BAND - 6, ro: innerR - 6 }
    : { ri: ring(d).ro + 3, ro: ring(d).ro + 3 + BAND }, [innerR, ring]);

  const geo = useMemo(() => {
    if (!root) return { sectors: [] as Sector[], bands: [] as Band[], size: 0, cx: 0, cy: 0, maxDepth: 0 };
    const weight = (n: CNode): number =>
      collapsed.has(n.id) || !n.children.length ? 1 : n.children.reduce((s, c) => s + weight(c), 0);
    const sectors: Sector[] = [];
    const bands: Band[] = [];
    let maxDepth = 0;
    const walk = (n: CNode, a0: number, a1: number, depth: number) => {
      maxDepth = Math.max(maxDepth, depth);
      if (depth > 0) sectors.push({ n, a0, a1, depth });
      if (n.spouse_name && showSpouse) bands.push({ n, a0, a1, depth, spouse: true });
      if (!collapsed.has(n.id) && n.children.length) {
        const total = n.children.reduce((s, c) => s + weight(c), 0);
        let a = a0;
        for (const c of n.children) {
          const cs = (a1 - a0) * (weight(c) / total);
          walk(c, a, a + cs, depth + 1);
          a += cs;
        }
      }
    };
    walk(root, -Math.PI / 2, -Math.PI / 2 + TAU, 0);
    const size = 2 * (innerR + maxDepth * pitch + 96) + 48;
    return { sectors, bands, size, cx: size / 2, cy: size / 2, maxDepth };
  }, [root, collapsed, innerR, showSpouse, pitch]);
  const geoRef = useRef(geo);
  geoRef.current = geo;

  const getSize = useCallback(() => ({ w: geoRef.current.size || 1, h: geoRef.current.size || 1 }), []);
  const { view, viewportSize, anim, dragging, viewportRef, zoomAt, centerOn, fit, onMouseDown } = usePanZoom(getSize, !loading && members.length > 0);

  const arcPath = (a0: number, a1: number, ri: number, ro: number) => {
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (r: number, a: number) => `${geo.cx + r * Math.cos(a)} ${geo.cy + r * Math.sin(a)}`;
    return `M ${p(ro, a0)} A ${ro} ${ro} 0 ${large} 1 ${p(ro, a1)} L ${p(ri, a1)} A ${ri} ${ri} 0 ${large} 0 ${p(ri, a0)} Z`;
  };
  const sectorBounds = useCallback((sector: Sector, ri: number, ro: number) => {
    const angles = [sector.a0, sector.a1];
    for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      if ((angle - sector.a0 + TAU * 2) % TAU <= sector.a1 - sector.a0) angles.push(angle);
    }
    const points = angles.flatMap(angle => [ri, ro].map(radius => ({
      x: geo.cx + radius * Math.cos(angle), y: geo.cy + radius * Math.sin(angle),
    })));
    return {
      left: Math.min(...points.map(point => point.x)), right: Math.max(...points.map(point => point.x)),
      top: Math.min(...points.map(point => point.y)), bottom: Math.max(...points.map(point => point.y)),
    };
  }, [geo.cx, geo.cy]);
  const midOf = useCallback((s: Sector, ri: number, ro: number) => {
    const am = (s.a0 + s.a1) / 2, rm = (ri + ro) / 2;
    return { am, rm, x: geo.cx + rm * Math.cos(am), y: geo.cy + rm * Math.sin(am) };
  }, [geo.cx, geo.cy]);

  const q = term.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!q) return [] as { n: CNode; spouse: boolean }[];
    const out: { n: CNode; spouse: boolean }[] = [];
    for (const n of byId.values()) {
      if (n.name.toLowerCase().includes(q)) out.push({ n, spouse: false });
      if (showSpouse && n.spouse_name?.toLowerCase().includes(q)) out.push({ n, spouse: true });
    }
    return out;
  }, [byId, q, showSpouse]);

  /* 标签：成员弧内放射书写；配偶婚环带内沿弧切向书写；放不下的统一引线外圈标注 */
  const labels = useMemo(() => {
    const internal: { key: string; x: number; y: number; deg: number; text: string; spouse: boolean; fs: number; muted?: boolean }[] = [];
    const ext: { key: string; ax: number; ay: number; ex: number; ey: number; side: number; text: string; spouse: boolean }[] = [];
    const fs = Math.min(18, Math.max(12, 9.5 / view.s));
    const fsSp = Math.min(fs, 11);
    const fsRank = Math.max(8, fs * 0.62);
    if (!showLabels || !geo.sectors.length) return { internal, ext, rout: 0, fs };
    const rout = innerR + (geo.maxDepth - 1) * pitch + ringW + (showSpouse ? BAND + 3 : 0);
    const pushExt = (key: string, am: number, ro: number, text: string, spouse: boolean) => {
      const side = Math.cos(am) >= 0 ? 1 : -1;
      ext.push({
        key, side, text, spouse,
        ax: geo.cx + (ro + 2) * Math.cos(am),
        ay: geo.cy + (ro + 2) * Math.sin(am),
        ex: 0,
        ey: geo.cy + (rout + 16) * Math.sin(am)
      });
    };
    for (const s of geo.sectors) {
      const { ri, ro } = ring(s.depth);
      const c = midOf(s, ri, ro);
      const arcW = (s.a1 - s.a0) * c.rm;
      const rank = s.n.gender === 'male' ? (s.n.sibling_rank || s.n.family_rank) : null;
      let deg = (c.am * 180) / Math.PI;
      if (Math.cos(c.am) < 0) deg += 180;
      if (arcW >= fs * 0.95 && s.n.name.length * fs * 1.05 <= ro - ri - 4) {
        internal.push({ key: `m${s.n.id}`, x: c.x, y: c.y, deg, text: s.n.name, spouse: false, fs });
        if (rank && arcW >= fs + fsRank + 6) {
          const off = fs / 2 + fsRank / 2 + 2;
          internal.push({
            key: `r${s.n.id}`, x: c.x - Math.sin(c.am) * off, y: c.y + Math.cos(c.am) * off,
            deg, text: `行${rank}`, spouse: false, fs: fsRank, muted: true,
          });
        }
      } else {
        pushExt(`m${s.n.id}`, c.am, ro, rank ? `${s.n.name} · 行${rank}` : s.n.name, false);
      }
    }
    for (const b of geo.bands) {
      if (b.depth === 0) continue; // 根配偶名横排于婚环顶部
      const { ri, ro } = bandOf(b.depth);
      const c = midOf(b, ri, ro);
      const name = b.n.spouse_name!;
      const arcLen = (b.a1 - b.a0) * c.rm;
      if (arcLen >= name.length * fsSp * 0.95) {
        let deg = (c.am * 180) / Math.PI + 90;
        if (Math.cos(c.am) < 0) deg += 180;
        internal.push({ key: `s${b.n.id}`, x: c.x, y: c.y, deg, text: name, spouse: true, fs: fsSp });
      } else {
        pushExt(`s${b.n.id}`, c.am, ro, name, true);
      }
    }
    for (const side of [1, -1]) {
      const list = ext.filter(e => e.side === side).sort((a, b) => a.ey - b.ey);
      const maxY = geo.cy + rout + 60;
      for (let i = 1; i < list.length; i++) list[i].ey = Math.max(list[i].ey, list[i - 1].ey + fs + 2);
      if (list.length && list[list.length - 1].ey > maxY) {
        list[list.length - 1].ey = maxY;
        for (let i = list.length - 2; i >= 0; i--) list[i].ey = Math.min(list[i].ey, list[i + 1].ey - fs - 2);
      }
      for (const e of list) e.ex = geo.cx + side * (rout + 30);
    }
    return { internal, ext, rout, fs };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, showLabels, ringW, innerR, view.s, pitch, showSpouse]);

  const renderGeometry = useMemo(() => {
    const bounds = viewportBounds(view, viewportSize);
    return {
      sectors: geo.sectors.filter(sector => {
        const { ri, ro } = ring(sector.depth);
        return intersectsViewport(sectorBounds(sector, ri, ro), bounds);
      }),
      bands: geo.bands.filter(band => {
        const { ri, ro } = bandOf(band.depth);
        return intersectsViewport(sectorBounds(band, ri, ro), bounds);
      }),
    };
  }, [geo, view, viewportSize, ring, bandOf, sectorBounds]);

  const renderLabels = useMemo(() => {
    const bounds = viewportBounds(view, viewportSize, 220);
    return {
      internal: labels.internal.filter(label => intersectsViewport({
        left: label.x - 80, right: label.x + 80, top: label.y - 30, bottom: label.y + 30,
      }, bounds)),
      ext: labels.ext.filter(label => intersectsViewport({
        left: Math.min(label.ax, label.ex) - 100, right: Math.max(label.ax, label.ex) + 160,
        top: label.ey - 30, bottom: label.ey + 30,
      }, bounds)),
    };
  }, [labels, view, viewportSize]);

  const focusParam = new URLSearchParams(location.search).get('focus');
  const focusId = focusParam ? Number(focusParam) : null;
  useEffect(() => {
    if (initRef.current || !geo.sectors.length) return;
    initRef.current = true;
    if (focusId && byId.has(focusId)) {
      const s = geo.sectors.find(x => x.n.id === focusId);
      if (s) {
        const { ri, ro } = ring(s.depth);
        const c = midOf(s, ri, ro);
        centerOn(c.x, c.y, 0);
        setPanel({ id: focusId, spouse: false });
        return;
      }
    }
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleFold = useCallback((id: number) => {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const reroot = (id: number | null) => {
    setRootId(id);
    setPanel(null);
    initRef.current = true;
    requestAnimationFrame(() => fit());
  };

  const revealMember = (id: number, spouse: boolean) => {
    const path = new Set<number>();
    let current = byId.get(id);
    while (current) {
      path.add(current.id);
      current = current.parent_id ? byId.get(current.parent_id) : undefined;
    }
    setCollapsed(previous => new Set([...previous].filter(value => !path.has(value))));
    pendingFocus.current = { id, spouse };
  };

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target || !geo.sectors.length) return;
    pendingFocus.current = null;
    const sector = target.spouse
      ? geo.bands.find(item => item.n.id === target.id)
      : geo.sectors.find(item => item.n.id === target.id);
    if (!sector) return;
    const { ri, ro } = target.spouse ? bandOf(sector.depth) : ring(sector.depth);
    const center = midOf(sector, ri, ro);
    centerOn(center.x, center.y, 0);
    setPanel(target);
  }, [geo, bandOf, ring, centerOn, midOf]);

  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || !hits.length) return;
    const hit = hits[0];
    if (rootId && !isWithinRoot(hit.n.id, rootId)) setRootId(null);
    revealMember(hit.n.id, hit.spouse);
  };

  const isWithinRoot = (id: number, ancestorId: number) => {
    let current = byId.get(id);
    while (current) {
      if (current.id === ancestorId) return true;
      current = current.parent_id ? byId.get(current.parent_id) : undefined;
    }
    return false;
  };

  useTreeUrlState({ rootId, collapsed, term, focusId: panel?.id });

  const panelNode = panel ? byId.get(panel.id) : undefined;
  const panelArc = useMemo(() => {
    if (!panelNode || !panel) return null;
    if (panel.spouse) {
      const b = geo.bands.find(x => x.n.id === panelNode.id);
      return b ? { ...bandOf(b.depth), s: b } : null;
    }
    const s = geo.sectors.find(x => x.n.id === panelNode.id);
    return s ? { ...ring(s.depth), s } : null;
  }, [panelNode, panel, geo, ring, bandOf]);
  const gens = useMemo(() => new Set(members.map(m => m.generation).filter(Boolean)).size, [members]);
  const centerR = showSpouse ? innerR - BAND - 10 : innerR - 10;

  if (loading) {
    return (
      <div className="tc-root items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-cinnabar-600"></div>
      </div>
    );
  }

  return (
    <div className="tc-root">
      <div className="tc-bar">
        <span className="tc-stats">{members.length} 人 · {gens} 世代 · 根：{root?.name || '—'}</span>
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
          <button onClick={() => setCollapsed(new Set())}>全部展开</button>
        </div>
      </div>
      <div className="tc-bar2">
        <label>环宽
          <input type="range" min={44} max={110} value={ringW} onChange={e => setRingW(+e.target.value)} />
          <span className="val">{ringW}</span>
        </label>
        <label>内径
          <input type="range" min={48} max={110} value={innerR} onChange={e => setInnerR(+e.target.value)} />
          <span className="val">{innerR}</span>
        </label>
        <label><input type="checkbox" checked={showSpouse} onChange={e => setShowSpouse(e.target.checked)} />配偶婚环</label>
        <label><input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} />姓名标签</label>
        <TreeExportMenu mode="fan" members={members} generationChars={generationChars}
          rootMemberId={rootId} collapsedIds={collapsed} showSpouse={showSpouse} showNotes={false} />
        {rootId && (
          <span className="tc-rootchip">
            以 {root?.name} 为根
            <button onClick={() => reroot(null)}>重置</button>
          </span>
        )}
        {!rootId && <span className="tc-rootchip hintchip">双击任意弧段可以其为根重排</span>}
      </div>

      {error && <div className="px-4 py-2"><InlineNotice message={error} onRetry={() => void refresh()} /></div>}

      {!root ? (
        <div className="flex-1 flex items-center justify-center text-slate-500">暂无家谱数据</div>
      ) : (
        <div ref={viewportRef} className={`tc-viewport${dragging ? ' dragging' : ''}`} onMouseDown={onMouseDown}>
          <div className={`tc-world${anim ? ' anim' : ''}`}
            style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.s})` }}>
            <svg className="tc-lines" width={geo.size} height={geo.size}>
              {Array.from({ length: geo.maxDepth }, (_, i) => i + 1).map(d => (
                <g key={d}>
                  <circle cx={geo.cx} cy={geo.cy} r={ring(d).ri} fill="none" stroke="#EAE7DF" strokeDasharray="3 5" />
                  <text x={geo.cx + 4} y={geo.cy - ring(d).ri - 4} fontSize={10} fill="#98948A"
                    stroke="#FFFDF8" strokeWidth={3} paintOrder="stroke">第{(root.generation || 1) + d - 1}世</text>
                </g>
              ))}

              {/* 配偶婚环：环抱成员弧外侧的整跨度环带 */}
              {renderGeometry.bands.map(b => {
                const { ri, ro } = bandOf(b.depth);
                const sel = panel?.id === b.n.id && panel.spouse;
                const hit = !!q && b.n.spouse_name!.toLowerCase().includes(q);
                const c = midOf(b, ri, ro);
                return (
                  <g key={`band-${b.n.id}`}>
                    <path d={arcPath(b.a0, b.a1, ri, ro)} className="fan-sector" data-stop-pan
                      role="button" tabIndex={0} aria-label={`查看${b.n.spouse_name}详情`}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setPanel({ id: b.n.id, spouse: true });
                        }
                      }}
                      fill={sel ? '#F4C8BC' : hit ? '#F6ECC9' : '#F9E3E6'}
                      stroke={sel ? '#B93A26' : hit ? '#C9972C' : '#FFFDF8'}
                      strokeWidth={sel || hit ? 2.5 : 1.2}
                      onClick={() => setPanel({ id: b.n.id, spouse: true })} />
                    {(b.a1 - b.a0) > 0.05 && (
                      <text x={geo.cx + (ro - 4) * Math.cos(c.am)} y={geo.cy + (ro - 4) * Math.sin(c.am) + 2}
                        textAnchor="middle" fontSize={6.5} fill="#D2543C" pointerEvents="none">♥</text>
                    )}
                  </g>
                );
              })}

              {/* 成员弧：完整角度，子女不再被配偶切分 */}
              {renderGeometry.sectors.map(s => {
                const { ri, ro } = ring(s.depth);
                const sel = panel?.id === s.n.id && !panel.spouse;
                const hit = !!q && s.n.name.toLowerCase().includes(q);
                return (
                  <path key={`sec-${s.n.id}`} d={arcPath(s.a0, s.a1, ri, ro)}
                    className="fan-sector" data-stop-pan
                    role="button" tabIndex={0} aria-label={`查看${s.n.name}详情`}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setPanel({ id: s.n.id, spouse: false });
                      }
                    }}
                    fill={FILL[s.n.gender || 'other']}
                    stroke={sel ? '#B93A26' : hit ? '#C9972C' : '#FFFDF8'}
                    strokeWidth={sel || hit ? 3 : 1.5}
                    onClick={() => setPanel({ id: s.n.id, spouse: false })}
                    onDoubleClick={() => reroot(s.n.id)} />
                );
              })}

              {renderLabels.internal.map(l => (
                <text key={l.key} className="fan-label" x={l.x} y={l.y}
                  transform={`rotate(${l.deg} ${l.x} ${l.y})`}
                  textAnchor="middle" dominantBaseline="middle"
                  fontSize={l.fs} fill={l.spouse ? '#9A2E1E' : l.muted ? '#98948A' : '#2E2C26'}>
                  {l.text}
                </text>
              ))}
              {renderLabels.ext.map(e => (
                <g key={e.key} className="fan-label">
                  <path d={`M ${e.ax} ${e.ay} L ${geo.cx + e.side * (labels.rout + 12)} ${e.ey} L ${e.ex - e.side * 4} ${e.ey}`}
                    fill="none" stroke="#B4B0A5" strokeWidth={Math.max(0.8, 1 / view.s)} />
                  <circle cx={e.ax} cy={e.ay} r={Math.max(1.2, 1.6 / view.s)} fill={e.spouse ? '#D2543C' : '#98948A'} />
                  <text x={e.ex} y={e.ey + labels.fs * 0.3} textAnchor={e.side === 1 ? 'start' : 'end'}
                    fontSize={labels.fs} fill={e.spouse ? '#9A2E1E' : '#2E2C26'}>
                    {e.text}
                  </text>
                </g>
              ))}

              {/* 圆心：始祖 + 根配偶婚环 */}
              {showSpouse && root.spouse_name && (
                <g>
                  <path d={arcPath(-Math.PI / 2, -Math.PI / 2 + TAU - 0.0001, bandOf(0).ri, bandOf(0).ro)}
                    className="fan-sector" data-stop-pan fill="#F9E3E6" stroke="#FFFDF8" strokeWidth={1.2}
                    role="button" tabIndex={0} aria-label={`查看${root.spouse_name}详情`}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setPanel({ id: root.id, spouse: true });
                      }
                    }}
                    onClick={() => setPanel({ id: root.id, spouse: true })} />
                  {showLabels && (
                    <text className="fan-label" x={geo.cx} y={geo.cy - (bandOf(0).ri + bandOf(0).ro) / 2 + 3.5}
                      textAnchor="middle" fontSize={Math.min(labels.fs, 10.5)} fill="#9A2E1E">
                      {root.spouse_name}
                    </text>
                  )}
                </g>
              )}
              <circle cx={geo.cx} cy={geo.cy} r={centerR} fill="#B93A26" className="fan-sector" data-stop-pan
                role="button" tabIndex={0} aria-label={`查看${root.name}详情`}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setPanel({ id: root.id, spouse: false });
                  }
                }}
                onClick={() => setPanel({ id: root.id, spouse: false })}
                onDoubleClick={() => rootId && reroot(null)} />
              <text x={geo.cx} y={geo.cy - 2} textAnchor="middle" fontSize={Math.min(17, centerR * 0.42)} fill="#FFFDF8"
                fontFamily='"Songti SC","STSong","Noto Serif SC",serif' fontWeight={700} pointerEvents="none">
                {root.name}
              </text>
              <text x={geo.cx} y={geo.cy + 14} textAnchor="middle" fontSize={8.5} fill="#FAE4DE" pointerEvents="none">
                第{root.generation || '?'}世 · {descCount(root)} 后代
              </text>
            </svg>
          </div>
          <div className="tc-hint">拖拽平移 · 滚轮缩放 · 单击看详情 · 双击换根 · 外圈粉环为配偶</div>
        </div>
      )}

      {panelNode && (
        <MemberPanel node={panelNode} isSpouse={panel!.spouse} collapsed={collapsed.has(panelNode.id)}
          user={user} canEdit={canEditContent}
          onClose={() => setPanel(null)}
          onCenter={() => {
            if (panelArc) {
              const c = midOf(panelArc.s, panelArc.ri, panelArc.ro);
              centerOn(c.x, c.y, 0);
            } else {
              centerOn(geo.cx, geo.cy, 0);
            }
          }}
          onFold={() => toggleFold(panelNode.id)} />
      )}
    </div>
  );
};

export default FanView;