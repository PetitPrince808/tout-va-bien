// Petit générateur de QR code (mode octets, correction M, versions 1 à 6).
const EC = { 1: [10, [16]], 2: [16, [28]], 3: [26, [44]], 4: [18, [32, 32]], 5: [24, [43, 43]], 6: [16, [27, 27, 27, 27]] };
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;
const rs = (d, n) => { let g = [1]; for (let i = 0; i < n; i++) { const h = Array(g.length + 1).fill(0); g.forEach((c, j) => { h[j] ^= c; h[j + 1] ^= mul(c, EXP[i]) }); g = h } const r = [...d, ...Array(n).fill(0)]; for (let i = 0; i < d.length; i++) { const f = r[i]; if (f) g.forEach((c, j) => r[i + j] ^= mul(c, f)) } return r.slice(d.length) };
module.exports = txt => {
  const by = [...Buffer.from(txt)]; let v = 1; while (v <= 6 && EC[v][1].reduce((a, b) => a + b) < by.length + 2) v++; if (v > 6) throw Error('adresse trop longue');
  const [ne, bl] = EC[v], cap = bl.reduce((a, b) => a + b); let bits = '0100' + by.length.toString(2).padStart(8, '0') + by.map(b => b.toString(2).padStart(8, '0')).join('');
  bits += '0'.repeat(Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits += '0'; const d = bits.match(/.{8}/g).map(b => parseInt(b, 2)); for (let i = 0; d.length < cap; i++) d.push(i % 2 ? 17 : 236);
  let o = 0; const B = bl.map(n => d.slice(o, o += n)), E = B.map(b => rs(b, ne)), out = []; for (let i = 0; i < Math.max(...bl); i++) B.forEach(b => i < b.length && out.push(b[i])); for (let i = 0; i < ne; i++) E.forEach(e => out.push(e[i]));
  const n = 17 + 4 * v, M = Array.from({ length: n }, () => Array(n).fill(null)), set = (r, c, x) => { if (r >= 0 && c >= 0 && r < n && c < n) M[r][c] = x };
  const F = (r, c) => { for (let i = -1; i < 8; i++) for (let j = -1; j < 8; j++) { const e = i >= 0 && i < 7 && j >= 0 && j < 7; set(r + i, c + j, e && (i % 6 == 0 || j % 6 == 0 || (i > 1 && i < 5 && j > 1 && j < 5)) ? 1 : 0) } }; F(0, 0); F(0, n - 7); F(n - 7, 0);
  if (v > 1) { const p = 4 * v + 10; for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) set(p + i, p + j, Math.max(Math.abs(i), Math.abs(j)) != 1 ? 1 : 0) }
  for (let i = 8; i < n - 8; i++) M[6][i] = M[i][6] = i % 2 ? 0 : 1; M[n - 8][8] = 1;
  const res = (i) => [[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8], [8, i < 8 ? n - 1 - i : i < 9 ? 15 - i : 14 - i]];
  for (let i = 0; i < 15; i++) res(i).forEach(([r, c]) => { if (M[r][c] === null) M[r][c] = 2 }); const fix = M.map(r => r.map(x => x !== null));
  const bs = out.map(b => b.toString(2).padStart(8, '0')).join(''); let k = 0; for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) { if (c == 6) c--; for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (const x of [c, c - 1]) if (!fix[r][x]) M[r][x] = +(bs[k++] || 0) } }
  const MK = [(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + (c / 3 | 0)) % 2, (r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2];
  let best, bp = 1e9; MK.forEach((f, m) => {
    const Q = M.map((r, i) => r.map((x, j) => fix[i][j] ? x : x ^ (f(i, j) == 0 ? 1 : 0))); let dt = (0 << 3 | m), rem = dt << 10; for (let i = 14; i >= 10; i--) if (rem >> i & 1) rem ^= 0x537 << (i - 10); const w = (dt << 10 | rem) ^ 0x5412;
    for (let i = 0; i < 15; i++) res(i).forEach(([r, c]) => Q[r][c] = w >> i & 1); Q[n - 8][8] = 1;
    let p = 0, dk = 0; for (let a = 0; a < 2; a++) for (let i = 0; i < n; i++) { let run = 0, last = -1; for (let j = 0; j < n; j++) { const x = a ? Q[j][i] : Q[i][j]; if (!a) dk += x; if (x == last) { run++; if (run == 5) p += 3; else if (run > 5) p++ } else { run = 1; last = x } } }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) if (Q[i][j] == Q[i + 1][j] && Q[i][j] == Q[i][j + 1] && Q[i][j] == Q[i + 1][j + 1]) p += 3; p += Math.floor(Math.abs(dk * 20 / (n * n) - 10)) * 10; if (p < bp) { bp = p; best = Q }
  });
  let path = ''; best.forEach((r, i) => r.forEach((x, j) => { if (x) path += `M${j + 3} ${i + 3}h1v1h-1z` })); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 6} ${n + 6}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 6}v${n + 6}H0z"/><path fill="#1d1024" d="${path}"/></svg>`;
};
