import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FamilyMember, GenerationChar } from '../types';
import {
  buildTreeJson,
  buildTreeSvg,
  exportTree,
  selectTreeMembers,
} from '../pages/tree/treeExport';
import type { TreeExportOptions } from '../pages/tree/treeExport';

const member = (id: number, name: string, parent_id: number | null, generation = 1): FamilyMember => ({
  id,
  user_id: null,
  name,
  gender: id % 2 === 0 ? 'female' : 'male',
  birth_date: '1900-01-01',
  death_date: null,
  phone: null,
  email: null,
  address: null,
  occupation: null,
  education: null,
  bio: null,
  notes: null,
  avatar_url: `https://example.invalid/avatar-${id}.png`,
  parent_id,
  spouse_name: null,
  spouse_origin: null,
  spouse_birth_date: null,
  spouse_death_date: null,
  generation,
  generation_char: null,
  sibling_rank: id,
  family_rank: id,
  created_at: null,
  updated_at: null,
});

const members: FamilyMember[] = [
  member(1, '始祖', null, 1),
  member(2, '长子', 1, 2),
  member(3, '长孙', 2, 3),
  member(4, '次子', 1, 2),
  member(5, '另一支始祖', null, 1),
  member(6, '另一支后代', 5, 2),
];

const generationChars: GenerationChar[] = [
  { id: 1, generation: 1, char: '元', hidden: false, created_at: null },
  { id: 2, generation: 2, char: '德', hidden: false, created_at: null },
  { id: 3, generation: 3, char: '昌', hidden: false, created_at: null },
];

const options = (overrides: Partial<TreeExportOptions> = {}): TreeExportOptions => ({
  mode: 'traditional',
  members,
  generationChars,
  rootMemberId: null,
  collapsedIds: new Set(),
  includeCollapsed: false,
  showSpouse: true,
  showNotes: true,
  title: '测试家谱',
  ...overrides,
});

const ids = (selected: FamilyMember[]) => selected.map(item => item.id);
const parseSvg = (svg: string) => {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(parsed.querySelector('parsererror')).toBeNull();
  return parsed;
};

beforeEach(() => {
  vi.mocked(URL.createObjectURL).mockReset();
  vi.mocked(URL.revokeObjectURL).mockReset();
});

describe('selectTreeMembers', () => {
  it('selects only the requested root branch and its descendants', () => {
    expect(ids(selectTreeMembers(options({ rootMemberId: 2 })))).toEqual([2, 3]);
  });

  it('keeps a collapsed member but excludes its descendants', () => {
    expect(ids(selectTreeMembers(options({ rootMemberId: 1, collapsedIds: new Set([1]) })))).toEqual([1]);
    expect(ids(selectTreeMembers(options({ collapsedIds: new Set([2]) })))).toEqual([1, 2, 4, 5, 6]);
  });

  it('includes collapsed descendants when includeCollapsed is enabled', () => {
    expect(ids(selectTreeMembers(options({
      rootMemberId: 1,
      collapsedIds: new Set([1, 2]),
      includeCollapsed: true,
    })))).toEqual([1, 2, 3, 4]);
  });

  it('rejects empty input and a missing root', () => {
    expect(() => selectTreeMembers(options({ members: [] }))).toThrow('没有可导出的家谱成员');
    expect(() => selectTreeMembers(options({ rootMemberId: 999 }))).toThrow('找不到作为导出根的成员');
  });
});

describe('buildTreeSvg', () => {
  it('escapes XML in titles, names, generation characters, spouse data and notes', () => {
    const dangerousName = '张<三 & 李> "四" \'五\'';
    const dangerousTitle = '<家谱 & "谱" \'甲\'>';
    const dangerousNotes = '<私密 & "事">';
    const data = [
      {
        ...member(1, dangerousName, null, 1),
        spouse_name: '王&妻',
        spouse_origin: '<籍贯>',
        notes: dangerousNotes,
      },
      member(2, '子', 1, 2),
    ];
    const result = buildTreeSvg(options({ members: data, title: dangerousTitle }));

    expect(result.svg).not.toContain('<家谱');
    expect(result.svg).not.toContain('张<三');
    expect(result.svg).toContain('&lt;家谱 &amp; &quot;谱&quot; &apos;甲&apos;&gt;');
    expect(result.svg).toContain('张&lt;三 &amp; 李&gt; &quot;四&quot; &apos;五&apos;');
    expect(result.svg).toContain('王&amp;妻');
    expect(result.svg).toContain('&lt;私密 &amp; &quot;事&quot;&gt;');

    const svg = parseSvg(result.svg);
    expect(svg.documentElement.localName).toBe('svg');
    expect(svg.querySelector('title')?.textContent).toBe(dangerousName);
    expect(svg.querySelector('rect[data-tree-background]')?.getAttribute('fill')).toBe('#F7F1E3');
    expect(svg.documentElement.getAttribute('viewBox')).toBe(`0 0 ${result.width} ${result.height}`);
  });

  it('is self-contained and never references avatars or other external images', () => {
    const result = buildTreeSvg(options());
    expect(result.svg).not.toContain('example.invalid');
    expect(result.svg).not.toContain('<image');
    expect(result.svg).not.toMatch(/\bhref\s*=/i);
    expect(result.svg).not.toMatch(/url\s*\(/i);
    expect(result.body).toContain('<style>');
    expect(result.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it('builds a traditional tree with member/spouse cards, hanging lines and generation characters', () => {
    const data = [{ ...members[0], spouse_name: '始祖配偶' }, ...members.slice(1)];
    const result = buildTreeSvg(options({ members: data, rootMemberId: 1 }));
    expect(result.body).toContain('data-traditional-cards="true"');
    expect(result.body).toContain('data-traditional-lines="true"');
    expect(result.body).toContain('data-member-id="1"');
    expect(result.body).toContain('data-spouse-id="1"');
    expect(result.body).toContain('data-generation-char="2"');
    expect(result.body).toContain('>德</text>');
    expect(result.body).toMatch(/<path d="M [^"]+" fill="none" stroke="#625E53"/);
    expect(result.body).toContain('transform="translate(0 108)"');
    expect(result.body).not.toContain('data-member-id="5"');
  });

  it('honors showSpouse and showNotes in traditional output', () => {
    const data = [{ ...members[0], notes: '只在校注开启时显示', spouse_name: '配偶' }, members[1]];
    const shown = buildTreeSvg(options({ members: data }));
    const hidden = buildTreeSvg(options({ members: data, showSpouse: false, showNotes: false }));
    expect(shown.body).toContain('data-spouse-id="1"');
    expect(shown.body).toContain('只在校注开启时显示');
    expect(hidden.body).not.toContain('data-spouse-id=');
    expect(hidden.body).not.toContain('只在校注开启时显示');
  });

  it('lays out collapsed descendants when includeCollapsed is enabled', () => {
    const result = buildTreeSvg(options({
      rootMemberId: 1,
      collapsedIds: new Set([1, 2]),
      includeCollapsed: true,
    }));
    expect(result.body).toContain('data-member-id="3"');
    expect(result.body).toContain('data-member-id="4"');
    expect(result.body).not.toContain('+2</text>');
  });

  it('builds a fan tree with a root centre, member arcs, spouse rings, labels and leader lines', () => {
    const longName = '一位名字非常非常长需要放到扇形图外部引线标注的家族成员';
    const data = [
      { ...member(1, '始祖', null, 1), spouse_name: '始祖配偶' },
      { ...member(2, longName, 1, 2), notes: '长孙备注' },
      member(4, '次子', 1, 2),
    ];
    const result = buildTreeSvg(options({ mode: 'fan', members: data, rootMemberId: 1 }));
    expect(result.width).toBeGreaterThan(result.height);
    expect(result.body).toContain('data-fan-root="true"');
    expect(result.body).toContain('data-fan-member="2"');
    expect(result.body).toContain('data-fan-spouse-ring="1"');
    expect(result.body).toContain('data-fan-generation="1"');
    expect(result.body).toContain('第1世 · 元');
    expect(result.body).toContain('data-fan-leader="true"');
    expect(result.body).toContain('data-fan-external-label="member-2"');
    expect(result.body).toContain('>始祖</text>');
    const externalLabel = parseSvg(result.svg).querySelector('[data-fan-external-label="member-2"] text');
    expect(externalLabel?.textContent).toContain(`${longName} · 德`);
    expect(externalLabel?.textContent).not.toContain('…');
    expect(externalLabel?.querySelectorAll('tspan').length).toBeGreaterThan(1);
    expect(result.body).not.toContain('example.invalid');
    parseSvg(result.svg);
  });

  it('prefixes male fan labels with their sibling rank', () => {
    const longName = '一位名字非常非常长需要放到扇形图外部引线标注的家族成员';
    const data = [members[0], member(2, '长子', 1, 2), member(3, '长孙', 1, 2), member(7, longName, 1, 2)];
    const result = buildTreeSvg(options({ mode: 'fan', members: data, rootMemberId: 1 }));
    const svg = parseSvg(result.svg);

    const male = svg.querySelector('[data-fan-label="3"]');
    expect(male?.textContent).toBe('③长孙');
    expect(male?.querySelector('tspan')?.textContent).toBe('③');
    const female = svg.querySelector('[data-fan-label="2"]');
    expect(female?.textContent).toBe('长子');
    expect(female?.querySelector('tspan')).toBeNull();
    const external = svg.querySelector('[data-fan-external-label="member-7"] text');
    expect(external?.textContent).toContain(`⑦${longName}`);
  });

  it('shrinks labels so narrow fan sectors still show member names', () => {
    const children = Array.from({ length: 30 }, (_, index) => member(index + 2, `成员${index + 1}`, 1, 2));
    const result = buildTreeSvg(options({ mode: 'fan', members: [members[0], ...children], rootMemberId: 1 }));
    const svg = parseSvg(result.svg);

    expect(svg.querySelectorAll('[data-fan-label]')).toHaveLength(children.length);
    expect(result.body).toContain('data-fan-label="2"');
    expect(result.body).not.toContain('data-fan-external-label="member-2"');
  });

  it('uses a compact canvas when all fan labels fit inside arcs', () => {
    const data = [members[0], members[1], members[3]];
    const result = buildTreeSvg(options({ mode: 'fan', members: data, rootMemberId: 1, showSpouse: false }));

    expect(result.body).not.toContain('data-fan-external-label=');
    expect(result.width).toBeLessThan(500);
    expect(result.body).toContain('data-fan-label="2"');
    expect(result.body).toContain('data-fan-label="4"');
  });

  it('exports fan members and labels without guide circles, frames or leader lines', () => {
    const longName = '一位名字非常非常长需要放到扇形图外部引线标注的家族成员';
    const data = [{ ...members[0], spouse_name: '始祖配偶' }, { ...member(2, longName, 1, 2) }, members[3]];
    const result = buildTreeSvg(options({ mode: 'fan', members: data, rootMemberId: 1, showGuides: false }));
    const svg = parseSvg(result.svg);

    expect(result.body).toContain('data-fan-root="true"');
    expect(result.body).toContain('data-fan-member="2"');
    expect(result.body).toContain('data-fan-external-label="member-2"');
    expect(result.body).toContain('始祖配偶');
    expect(result.body).not.toContain('data-fan-generations=');
    expect(result.body).not.toContain('data-fan-leader=');
    expect(result.body).not.toContain('stroke="#C9BCA4"');
    expect(result.body).not.toContain('stroke="#D8CDB7"');
    expect(svg.querySelectorAll('path[fill="none"], circle[fill="none"]')).toHaveLength(0);
  });

  it('includes every root when exporting a multi-root fan tree', () => {
    const result = buildTreeSvg(options({ mode: 'fan', rootMemberId: null }));
    const svg = parseSvg(result.svg);
    expect(svg.querySelectorAll('[data-fan-root]')).toHaveLength(2);
    expect(result.body).toContain('data-member-id="1"');
    expect(result.body).toContain('data-member-id="5"');
    expect(result.body).toContain('data-member-id="6"');
  });

  it('honors root, collapse, spouse and note options in fan output', () => {
    const data = [{ ...members[0], spouse_name: '配偶', notes: '根备注' }, members[1], members[2]];
    const collapsed = buildTreeSvg(options({
      mode: 'fan',
      members: data,
      rootMemberId: 1,
      collapsedIds: new Set([1]),
    }));
    expect(collapsed.body).toContain('data-fan-root="true"');
    expect(collapsed.body).not.toContain('data-fan-member="2"');
    expect(collapsed.body).toContain('根备注');

    const plain = buildTreeSvg(options({
      mode: 'fan',
      members: data,
      showSpouse: false,
      showNotes: false,
    }));
    expect(plain.body).not.toContain('data-fan-spouse-ring=');
    expect(plain.body).not.toContain('根备注');
  });
});

describe('buildTreeJson', () => {
  it('contains the versioned schema, timestamp, root and selected data', () => {
    const json = JSON.parse(buildTreeJson(options({ rootMemberId: 2, collapsedIds: new Set([2]) })));
    expect(json.schemaVersion).toBe(1);
    expect(new Date(json.exportedAt).toISOString()).toBe(json.exportedAt);
    expect(json.rootMemberId).toBe(2);
    expect(json.members.map((item: FamilyMember) => item.id)).toEqual([2]);
    expect(json.generationChars).toEqual(generationChars);
  });

  it('exports collapsed descendants when requested', () => {
    const json = JSON.parse(buildTreeJson(options({
      rootMemberId: 1,
      collapsedIds: new Set([1]),
      includeCollapsed: true,
    })));
    expect(ids(json.members)).toEqual([1, 2, 3, 4]);
  });
});

describe('exportTree', () => {
  it.each(['json', 'svg'] as const)('downloads %s and revokes its object URL', async format => {
    vi.mocked(URL.createObjectURL).mockReturnValue(`blob:tree-${format}`);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    await exportTree(options(), format);

    expect(click).toHaveBeenCalledOnce();
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(`blob:tree-${format}`);
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('adds a timestamp to the downloaded filename', async () => {
    let filename = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      filename = this.download;
    });

    await exportTree(options(), 'json');

    expect(filename).toMatch(/^测试家谱_\d{8}-\d{6}\.json$/);
    expect(click).toHaveBeenCalledOnce();
  });

  it('rejects an empty tree without creating a download', async () => {
    await expect(exportTree(options({ members: [] }), 'json')).rejects.toThrow('没有可导出的家谱成员');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});

describe('column export', () => {
  const dense = (): { members: FamilyMember[]; chars: GenerationChar[] } => {
    const out: FamilyMember[] = [];
    let next = 1;
    const add = (parent: number | null, generation: number, gender: 'male' | 'female', spouse: string | null): number => {
      const id = next++;
      const m = member(id, `成员${id}`, parent, generation);
      m.gender = gender;
      m.spouse_name = spouse;
      m.sibling_rank = id;
      m.family_rank = id;
      out.push(m);
      return id;
    };
    const root = add(null, 21, 'male', '配偶甲');
    for (let s = 1; s <= 3; s++) {
      const son = add(root, 22, 'male', `媳${s}`);
      for (let k = 1; k <= 3; k++) {
        const male = k % 2 === 1;
        const kid = add(son, 23, male ? 'male' : 'female', male ? `媳${s}${k}` : `婿${s}${k}`);
        if (!male) continue;
        for (let j = 1; j <= 2; j++) {
          const male2 = j % 2 === 1;
          const g24 = add(kid, 24, male2 ? 'male' : 'female', male2 ? `孙媳${j}` : `孙婿${j}`);
          if (!male2) continue;
          for (let t = 1; t <= 2; t++) {
            const male3 = t % 2 === 1;
            const g25 = add(g24, 25, male3 ? 'male' : 'female', male3 ? `曾媳${t}` : `曾婿${t}`);
            if (male3) add(g25, 26, 'female', null);
          }
        }
      }
    }
    const chars: GenerationChar[] = [21, 22, 23, 24, 25, 26].map((generation, i) => ({
      id: i + 1, generation, char: '冠达正让问好'[i], hidden: false, created_at: null,
    }));
    return { members: out, chars };
  };

  const columnOptions = (overrides: Partial<TreeExportOptions> = {}): TreeExportOptions => {
    const { members: denseMembers, chars } = dense();
    return options({ mode: 'column', members: denseMembers, generationChars: chars, ...overrides });
  };

  const texts = (svg: string): string[] => [...parseSvg(svg).querySelectorAll('text')].map(node => node.textContent || '');

  it('lays out one column per generation with complete names and no daughter annotations', () => {
    const { members: denseMembers } = dense();
    const doc = buildTreeSvg(columnOptions());
    const all = texts(doc.svg).join('\n');
    expect(doc.width).toBeGreaterThan(0);
    expect(doc.height).toBeGreaterThan(0);
    for (const m of denseMembers) expect(all).toContain(m.name);
    expect(all).not.toContain('…');
    expect(all).not.toMatch(/长女|次女|[三四五六七八九十]女\)/);
    for (const label of ['廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '冠字辈', '好字辈']) expect(all).toContain(label);
  });

  it('mirrors male rank marks and spouse lines, and drops them when toggled off', () => {
    const withNotes = texts(buildTreeSvg(columnOptions()).svg).join('\n');
    expect(withNotes).toContain('①');
    expect(withNotes).toContain('(妻) 配偶甲');
    expect(withNotes).toContain('(婿) ');
    const plain = texts(buildTreeSvg(columnOptions({ showNotes: false, showSpouse: false })).svg).join('\n');
    expect(plain).not.toContain('①');
    expect(plain).not.toContain('(妻)');
    expect(plain).not.toContain('(婿)');
  });

  it('honours collapsed branches with a descendant count marker', () => {
    const { members: denseMembers } = dense();
    const root = denseMembers[0];
    const all = texts(buildTreeSvg(columnOptions({ collapsedIds: new Set([root.id]) })).svg).join('\n');
    expect(all).toContain(root.name);
    expect(all).not.toContain('成员2');
    expect(all).toContain(`+${denseMembers.length - 1}`);
  });

  it('keeps multiple roots in shared generation columns', () => {
    const all = texts(buildTreeSvg(options({ mode: 'column' })).svg).join('\n');
    expect(all).toContain('始祖');
    expect(all).toContain('另一支始祖');
    expect(all).toContain('元字辈');
  });
});
