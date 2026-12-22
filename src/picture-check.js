// One shape check for a picture's data, shared by the app (feed pictures), the Pages Functions
// (publishing) and the picture pipeline, so all three agree on what a valid picture is.
// A picture: { id, name, tier 0-3, w, h, pal: [[hex, name], ...], d: one base-36 digit per square }.
function tmCheckPicture(p) {
  const bad = (why) => { throw new Error(`picture ${p && p.id ? p.id : '?'}: ${why}`); };
  if (!p || typeof p !== 'object') bad('not an object');
  if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(p.id)) bad('id must be lower-case letters, digits and dashes');
  if (p.id.startsWith('my-')) bad('ids starting with my- belong to pictures made from photos');
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 40) bad('name must be 1 to 40 characters');
  if (![0, 1, 2, 3].includes(p.tier)) bad('tier must be 0, 1, 2 or 3');
  if (!Number.isInteger(p.w) || !Number.isInteger(p.h) || p.w < 8 || p.h < 8 || p.w > 160 || p.h > 160) bad('w and h must be whole numbers from 8 to 160');
  if (!Array.isArray(p.pal) || p.pal.length < 2 || p.pal.length > 36) bad('pal must have 2 to 36 colours');
  p.pal.forEach((c, i) => {
    if (!Array.isArray(c) || !/^#[0-9a-f]{6}$/.test(c[0]) || typeof c[1] !== 'string' || !c[1].trim() || c[1].length > 30) bad(`colour ${i + 1} must be ["#rrggbb", "name"]`);
  });
  if (typeof p.d !== 'string' || p.d.length !== p.w * p.h) bad('d must have one digit per square');
  const used = new Array(p.pal.length).fill(0);
  for (let i = 0; i < p.d.length; i++) {
    const v = parseInt(p.d[i], 36);
    if (!(v >= 0 && v < p.pal.length)) bad(`square ${i} uses a colour that isn't in pal`);
    used[v]++;
  }
  if (used.some((n) => n === 0)) bad('every colour in pal must be used');
  return p;
}
if (typeof module !== 'undefined' && module.exports) module.exports = tmCheckPicture;
