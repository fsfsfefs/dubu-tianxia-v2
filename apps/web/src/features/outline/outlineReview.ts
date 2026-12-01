import type {ImportedOutlineEntry} from '../../api';

export function outlineRowIssues(rows: ImportedOutlineEntry[], pageCount: number): string[] {
  return rows.map((row, index) => {
    const issues: string[] = [];
    if (!row.title.trim() || row.title.trim().length > 500) issues.push('请填写1至500字的章节标题');
    if (!Number.isInteger(row.page) || row.page < 1 || row.page > pageCount) issues.push(`请使用1至${pageCount}之间的实际PDF页码`);
    if (!Number.isInteger(row.depth) || row.depth < 0 || row.depth > 20) issues.push('层级须为0至20之间的整数');
    if (index === 0 && row.depth !== 0) issues.push('首项层级须为0');
    if (index > 0 && row.depth > rows[index - 1].depth + 1) issues.push('层级不能跳级，请核对上级章节');
    if (index > 0 && row.page < rows[index - 1].page) issues.push(`页码早于上一项（PDF第${rows[index - 1].page}页），请调整页码或顺序`);
    return issues.join('；');
  });
}

export function sortOutlineByPage(rows: ImportedOutlineEntry[]): ImportedOutlineEntry[] {
  // Preserve the relative order on the same page; never invent page numbers/depths.
  return rows.map((row, index) => ({row, index})).sort((a, b) => a.row.page - b.row.page || a.index - b.index).map(item => item.row);
}
