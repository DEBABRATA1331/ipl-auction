import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import Papa from 'papaparse';
import { TEAMS, SQUAD_MIN, ROLE_GROUPS } from './constants';
import { activeTeams, teamStats } from './rules';
import { fmt, fmtPdf } from './money';
import { badgePngDataUrl } from './badges';

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

const TAG_LABEL = { retained: 'Retained', rtm: 'RTM', bought: 'Bought' };

export function computeHighlights(room, players) {
  const teams = activeTeams(room);
  const allSales = Object.entries(room.sales || {}).map(([pid, s]) => ({
    ...(players[pid] || { id: pid, name: pid, country: '', role: 'Batter', basePrice: 0 }),
    ...s,
  }));
  const auctionSales = allSales.filter((s) => s.type !== 'retained');
  const pool = auctionSales.length ? auctionSales : allSales;

  const mostExpensive = pool.length
    ? [...pool].sort((a, b) => b.price - a.price)[0]
    : null;

  const withBase = auctionSales.filter((s) => s.basePrice > 0);
  const bestBargain = withBase.length
    ? [...withBase].sort((a, b) => {
        const ra = a.price / a.basePrice;
        const rb = b.price / b.basePrice;
        return ra - rb || b.basePrice - a.basePrice || a.price - b.price;
      })[0]
    : null;

  const stats = teams.map((id) => ({
    ...teamStats(room, players, id),
    boughtCount: allSales.filter((s) => s.team === id && s.type !== 'retained').length,
  }));

  const mostBought = stats.length
    ? [...stats].sort((a, b) => b.boughtCount - a.boughtCount || b.count - a.count)[0]
    : null;

  const highestSpend = stats.length
    ? [...stats].sort((a, b) => b.spent - a.spent)[0]
    : null;

  return { mostExpensive, bestBargain, mostBought, highestSpend };
}

function slug(name) {
  return (name || 'ipl-auction').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ipl-auction';
}

export async function exportPdf(room, players) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const teams = activeTeams(room);
  const hi = computeHighlights(room, players);
  const dateStr = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const badgeImgs = Object.fromEntries(
    await Promise.all(teams.map(async (id) => [id, await badgePngDataUrl(id, 140)])),
  );

  // ---- Page 1: Cover page ----
  doc.setFillColor(10, 16, 38);
  doc.rect(0, 0, W, 130, 'F');
  doc.setFillColor(245, 197, 66);
  doc.rect(0, 130, W, 4, 'F');

  doc.setTextColor(245, 197, 66);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('IPL AUCTION SUMMARY REPORT', 40, 46);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(26);
  doc.text(room.name || 'IPL Auction', 40, 82);

  doc.setTextColor(200, 210, 230);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Date: ${dateStr}   |   Room: ${room.code}   |   Purse: ${fmtPdf(room.settings.purse)}   |   Mode: ${room.settings.mode === 'mega' ? 'Mega + Retentions' : 'Fresh Auction'}`,
    40,
    108,
  );

  // Highlights section
  doc.setTextColor(20, 28, 56);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('Auction Highlights', 40, 166);

  autoTable(doc, {
    startY: 176,
    margin: { left: 40, right: 40 },
    head: [['Award', 'Winner', 'Detail']],
    body: [
      ['Most Expensive Buy', hi.mostExpensive ? `${hi.mostExpensive.name} (${hi.mostExpensive.team})` : '-', hi.mostExpensive ? fmtPdf(hi.mostExpensive.price) : '-'],
      ['Best Bargain', hi.bestBargain ? `${hi.bestBargain.name} (${hi.bestBargain.team})` : '-', hi.bestBargain ? `${fmtPdf(hi.bestBargain.price)} vs ${fmtPdf(hi.bestBargain.basePrice)} base` : '-'],
      ['Most Players Bought', hi.mostBought ? TEAMS[hi.mostBought.teamId].name : '-', hi.mostBought ? `${hi.mostBought.boughtCount} bought (${hi.mostBought.count} total)` : '-'],
      ['Highest Spend', hi.highestSpend ? TEAMS[hi.highestSpend.teamId].name : '-', hi.highestSpend ? `${fmtPdf(hi.highestSpend.spent)} spent` : '-'],
    ],
    headStyles: { fillColor: [22, 32, 70], textColor: [245, 197, 66] },
    styles: { fontSize: 9.5, cellPadding: 6 },
    theme: 'grid',
  });

  // Franchise overview table
  const afterHiY = doc.lastAutoTable.finalY + 24;
  doc.setTextColor(20, 28, 56);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('Franchise Overview', 40, afterHiY);

  autoTable(doc, {
    startY: afterHiY + 10,
    margin: { left: 40, right: 40 },
    head: [['Team', 'Owner', 'Squad', 'Overseas', 'Spent', 'Purse Left', 'Status']],
    body: teams.map((id) => {
      const st = teamStats(room, players, id);
      const owner = room.teams[id].owner ? room.members?.[room.teams[id].owner]?.name || '-' : 'Unassigned';
      return [
        `${id} — ${TEAMS[id].name}`,
        owner,
        String(st.count),
        `${st.overseas}/8`,
        fmtPdf(st.spent),
        fmtPdf(st.purseLeft),
        st.count < SQUAD_MIN ? `Under 18 (${st.count}/18)` : 'Complete',
      ];
    }),
    headStyles: { fillColor: [22, 32, 70], textColor: [245, 197, 66] },
    styles: { fontSize: 9, cellPadding: 5 },
    theme: 'striped',
  });

  // ---- Per-team pages ----
  for (const id of teams) {
    doc.addPage();
    const t = TEAMS[id];
    const st = teamStats(room, players, id);
    const owner = room.teams[id].owner ? room.members?.[room.teams[id].owner]?.name || '-' : 'Unassigned';
    const [pr, pg, pb] = hexToRgb(t.primary);
    const [sr, sg, sb] = hexToRgb(t.secondary);
    const [tr, tg, tb] = hexToRgb(t.text);

    doc.setFillColor(pr, pg, pb);
    doc.rect(0, 0, W, 86, 'F');
    doc.setFillColor(sr, sg, sb);
    doc.rect(0, 86, W, 5, 'F');

    const badge = badgeImgs[id];
    const textX = badge ? 108 : 40;
    if (badge) {
      doc.addImage(badge, 'PNG', 40, 16, 54, 54);
    }

    doc.setTextColor(tr, tg, tb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.text(`${id} — ${t.name}`, textX, 44);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.text(
      `Owner: ${owner}   |   Players: ${st.count}   |   Overseas: ${st.overseas}/8   |   Spent: ${fmtPdf(st.spent)}   |   Purse Left: ${fmtPdf(st.purseLeft)}`,
      textX,
      68,
    );

    let tableStartY = 112;
    if (st.count < SQUAD_MIN) {
      doc.setTextColor(185, 28, 28);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(`FLAG: Squad has ${st.count} players (minimum required is ${SQUAD_MIN}).`, 40, 110);
      tableStartY = 126;
    }

    const roleOrder = ROLE_GROUPS.flatMap((g) => g.roles);
    const sortedSquad = [...st.squad].sort(
      (a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role) || b.price - a.price,
    );

    const rows = sortedSquad.map((p, idx) => [
      String(idx + 1),
      p.name,
      p.role,
      p.country,
      TAG_LABEL[p.type] || 'Bought',
      fmtPdf(p.price),
    ]);
    rows.push(['', `Total (${st.count} players)`, '', '', `Purse left: ${fmtPdf(st.purseLeft)}`, fmtPdf(st.spent)]);

    autoTable(doc, {
      startY: tableStartY,
      margin: { left: 40, right: 40 },
      head: [['#', 'Player', 'Role', 'Country', 'Tag', 'Price']],
      body: rows,
      headStyles: { fillColor: [pr, pg, pb], textColor: [tr, tg, tb] },
      styles: { fontSize: 9, cellPadding: 5 },
      didParseCell(data) {
        if (data.row.index === rows.length - 1) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [240, 242, 248];
        }
      },
      theme: 'grid',
    });
  }

  // ---- Final page: Unsold players ----
  doc.addPage();
  const soldIds = new Set(Object.keys(room.sales || {}));
  const unsold = Object.values(players)
    .filter((p) => !soldIds.has(p.id) && !room.removed?.[p.id] && (room.unsold?.[p.id] || Object.keys(room.unsold || {}).length === 0))
    .sort((a, b) => b.basePrice - a.basePrice || a.name.localeCompare(b.name));
  // Prefer explicit room.unsold list; if players remain untouched in queue, list explicit unsold first
  const explicitUnsold = Object.keys(room.unsold || {})
    .filter((id) => !room.removed?.[id])
    .map((id) => players[id])
    .filter(Boolean)
    .sort((a, b) => b.basePrice - a.basePrice || a.name.localeCompare(b.name));
  const unsoldRows = (explicitUnsold.length ? explicitUnsold : unsold).map((p, idx) => [
    String(idx + 1),
    p.name,
    p.country,
    p.role,
    p.category,
    fmtPdf(p.basePrice),
  ]);

  doc.setFillColor(14, 21, 48);
  doc.rect(0, 0, W, 68, 'F');
  doc.setTextColor(245, 197, 66);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(`Unsold Players (${unsoldRows.length})`, 40, 42);

  if (unsoldRows.length === 0) {
    doc.setTextColor(40, 40, 40);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.text('No unsold players.', 40, 100);
  } else {
    autoTable(doc, {
      startY: 86,
      margin: { left: 40, right: 40 },
      head: [['#', 'Player', 'Country', 'Role', 'Category', 'Base Price']],
      body: unsoldRows,
      headStyles: { fillColor: [22, 32, 70], textColor: [245, 197, 66] },
      styles: { fontSize: 8.5, cellPadding: 4.5 },
      theme: 'striped',
    });
  }

  // Page footers
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(130, 140, 160);
    doc.text(`${room.name || 'IPL Auction'} · Page ${i} of ${pages}`, W - 40, H - 18, { align: 'right' });
  }

  doc.save(`${slug(room.name)}-auction-results.pdf`);
}

export function exportCsv(room, players) {
  const rows = [];
  const sales = room.sales || {};
  Object.entries(sales)
    .sort((a, b) => (a[1].team || '').localeCompare(b[1].team || '') || b[1].price - a[1].price)
    .forEach(([pid, s]) => {
      const p = players[pid] || { name: pid, country: '', role: '', category: '', tier: '', basePrice: 0, previousTeam: '' };
      rows.push({
        Status: TAG_LABEL[s.type] || 'Bought',
        Team: s.team,
        Player: p.name,
        Country: p.country,
        Role: p.role,
        Category: p.category,
        Tier: p.tier,
        'Base Price (L)': p.basePrice,
        'Price (L)': s.price,
        Price: fmt(s.price, { rupee: false }),
        'Previous Team': p.previousTeam || '',
      });
    });

  Object.keys(room.unsold || {}).forEach((pid) => {
    if (room.removed?.[pid]) return;
    const p = players[pid];
    if (!p) return;
    rows.push({
      Status: 'Unsold',
      Team: '',
      Player: p.name,
      Country: p.country,
      Role: p.role,
      Category: p.category,
      Tier: p.tier,
      'Base Price (L)': p.basePrice,
      'Price (L)': '',
      Price: '',
      'Previous Team': p.previousTeam || '',
    });
  });

  const csv = '\uFEFF' + Papa.unparse(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug(room.name)}-auction-results.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
