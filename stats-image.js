import sharp from 'sharp';

const WIDTH = 768;
const HEIGHT = 1024;

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;'
  }[char]));
}

function formatCount(value) {
  const count = Number(value);
  return Number.isFinite(count) ? String(Math.max(0, Math.floor(count))) : '0';
}

function truncate(value, length) {
  const text = Array.from(String(value ?? ''));
  return text.length > length ? `${text.slice(0, length - 1).join('')}…` : text.join('');
}

function recentCard(item, index) {
  const top = 642 + index * 82;
  const score = Math.max(0, Number(item.score) || 0);
  const total = Math.max(0, Number(item.total) || 0);
  const ratio = total ? Math.min(1, score / total) : 0;
  const title = escapeXml(truncate(item.title || 'Nomsiz test', 38));
  return `<g>
    <rect x="50" y="${top}" width="668" height="72" rx="20" fill="#FFFFFF" fill-opacity=".12" stroke="#FFFFFF" stroke-opacity=".28"/>
    <text x="76" y="${top + 31}" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="24" font-weight="700">${title}</text>
    <text x="690" y="${top + 31}" fill="#FFE541" font-family="Arial, sans-serif" font-size="24" font-weight="800" text-anchor="end">${score}/${total}</text>
    <rect x="76" y="${top + 45}" width="614" height="12" rx="6" fill="#FFFFFF" fill-opacity=".22"/>
    <rect x="76" y="${top + 45}" width="${614 * ratio}" height="12" rx="6" fill="url(#score)"/>
  </g>`;
}

function statCard({ x, gradient, count, firstLine, secondLine }) {
  const value = escapeXml(formatCount(count));
  const size = value.length > 4 ? 42 : value.length > 2 ? 52 : 64;
  return `<g filter="url(#shadow)">
    <rect x="${x}" y="370" width="216" height="184" rx="30" fill="url(#${gradient})" stroke="#FFFFFF" stroke-opacity=".65" stroke-width="2"/>
    <circle cx="${x + 24}" cy="395" r="13" fill="#FFFFFF" fill-opacity=".48"/>
    <circle cx="${x + 191}" cy="525" r="18" fill="#FFFFFF" fill-opacity=".3"/>
    <text x="${x + 108}" y="459" fill="#201451" font-family="Arial, sans-serif" font-size="${size}" font-weight="900" text-anchor="middle">${value}</text>
    <text x="${x + 108}" y="500" fill="#201451" font-family="Arial, sans-serif" font-size="19" font-weight="800" text-anchor="middle">${escapeXml(firstLine)}</text>
    <text x="${x + 108}" y="526" fill="#201451" font-family="Arial, sans-serif" font-size="19" font-weight="800" text-anchor="middle">${escapeXml(secondLine)}</text>
  </g>`;
}

export async function renderResultsImage({
  name,
  createdCount,
  friendAttempts,
  completedCount,
  recent = [],
  botUsername = ''
}) {
  const safeName = escapeXml(truncate(name || 'Do‘st', 22));
  const initial = escapeXml(Array.from(String(name || 'D').trim())[0]?.toUpperCase() || 'D');
  const stars = Array.from({ length: 92 }, (_, index) => {
    const x = (index * 83 + 19) % WIDTH;
    const y = (index * 137 + 41) % HEIGHT;
    const radius = 0.8 + (index % 4) * 0.45;
    const opacity = 0.18 + (index % 5) * 0.1;
    return `<circle cx="${x}" cy="${y}" r="${radius}" fill="#FFFFFF" fill-opacity="${opacity.toFixed(2)}"/>`;
  }).join('');
  const bulbs = Array.from({ length: 11 }, (_, index) => {
    const x = 26 + index * 72;
    const y = 31 + Math.sin(index * 0.58) * 18;
    return `<path d="M${x} 0v${y}" stroke="#FFD55C" stroke-width="2"/>
      <circle cx="${x}" cy="${y}" r="8" fill="#FFD65A" filter="url(#glow)"/>`;
  }).join('');
  const cards = recent.length
    ? recent.slice(0, 4).map(recentCard).join('')
    : `<rect x="50" y="642" width="668" height="72" rx="20" fill="#FFFFFF" fill-opacity=".12" stroke="#FFFFFF" stroke-opacity=".28"/>
       <text x="384" y="686" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="22" font-weight="700" text-anchor="middle">Hali test yechmagansiz</text>`;
  const decorations = recent.length <= 2 ? `<g filter="url(#shadow)">
    <rect x="65" y="858" width="114" height="94" rx="8" fill="#F32966"/>
    <rect x="54" y="839" width="136" height="28" rx="8" fill="#FF5A8D"/>
    <rect x="108" y="839" width="27" height="113" fill="#FFD34F"/>
    <path d="M121 839c-54-57-67-2 0 0 67-56 79-2 0 0" fill="none" stroke="#FFD34F" stroke-width="12"/>
    <rect x="199" y="888" width="86" height="64" rx="8" fill="#8C38E8"/>
    <rect x="190" y="875" width="104" height="22" rx="7" fill="#A65CF2"/>
    <rect x="229" y="875" width="22" height="77" fill="#FFE35C"/>
    <rect x="574" y="850" width="126" height="102" rx="9" fill="#E72C59"/>
    <rect x="564" y="830" width="146" height="29" rx="8" fill="#FF507D"/>
    <rect x="625" y="830" width="25" height="122" fill="#FFD34F"/>
    <path d="M637 831c-52-54-68-3 0 0 66-56 81-2 0 0" fill="none" stroke="#FFD34F" stroke-width="12"/>
    <path d="M0 972Q190 926 384 972T768 972v52H0z" fill="#FFFFFF" fill-opacity=".6"/>
  </g>` : '';
  const handle = botUsername ? `@${botUsername}` : 'Do‘stlaringni sinab ko‘r!';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
    <defs>
      <linearGradient id="background" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#13053E"/>
        <stop offset=".52" stop-color="#321080"/>
        <stop offset="1" stop-color="#17064B"/>
      </linearGradient>
      <radialGradient id="halo">
        <stop stop-color="#D13CFF" stop-opacity=".48"/>
        <stop offset="1" stop-color="#8D32FF" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="gold" x2="0" y2="1">
        <stop stop-color="#FFE96A"/>
        <stop offset="1" stop-color="#FFB923"/>
      </linearGradient>
      <linearGradient id="pink" x2="0" y2="1">
        <stop stop-color="#FF6DB8"/>
        <stop offset="1" stop-color="#F42C83"/>
      </linearGradient>
      <linearGradient id="cyan" x2="0" y2="1">
        <stop stop-color="#6BF4F4"/>
        <stop offset="1" stop-color="#20C8E6"/>
      </linearGradient>
      <linearGradient id="score">
        <stop stop-color="#FF329B"/>
        <stop offset="1" stop-color="#FFE12D"/>
      </linearGradient>
      <filter id="shadow" x="-20%" y="-20%" width="140%" height="150%">
        <feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#08001F" flood-opacity=".5"/>
      </filter>
      <filter id="glow" x="-150%" y="-150%" width="400%" height="400%">
        <feGaussianBlur stdDeviation="7" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#background)"/>
    <circle cx="185" cy="320" r="330" fill="url(#halo)"/>
    <circle cx="650" cy="760" r="330" fill="url(#halo)" opacity=".55"/>
    ${stars}
    <path d="M0 50C160 92 277 16 402 43S633 88 768 28" fill="none" stroke="#FFD55C" stroke-width="2" opacity=".8"/>
    ${bulbs}
    <text x="48" y="112" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="48" font-weight="900">Bilasanmi<tspan fill="#FFE12D">?</tspan></text>
    <rect x="535" y="71" width="184" height="52" rx="26" fill="#28D7E8"/>
    <text x="627" y="105" fill="#081D58" font-family="Arial, sans-serif" font-size="19" font-weight="800" text-anchor="middle">NATIJALARIM</text>
    <circle cx="112" cy="226" r="61" fill="url(#pink)" stroke="#FFE14D" stroke-width="7" filter="url(#shadow)"/>
    <text x="112" y="243" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="54" font-weight="900" text-anchor="middle">${initial}</text>
    <text x="200" y="201" fill="#FFE12D" font-family="Arial, sans-serif" font-size="23" font-weight="800">Salom,</text>
    <text x="200" y="247" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="40" font-weight="900">${safeName}</text>
    <text x="50" y="330" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="30" font-weight="900">Natijalaringiz</text>
    ${statCard({ x: 48, gradient: 'gold', count: createdCount, firstLine: 'Siz yaratgan', secondLine: 'testlar' })}
    ${statCard({ x: 276, gradient: 'pink', count: friendAttempts, firstLine: 'Do‘stlar', secondLine: 'yechgan' })}
    ${statCard({ x: 504, gradient: 'cyan', count: completedCount, firstLine: 'Siz yechgan', secondLine: 'testlar' })}
    <text x="50" y="610" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="29" font-weight="900">So‘nggi yechgan testlaringiz</text>
    ${cards}
    ${decorations}
    <path d="M0 985Q190 940 384 985T768 985v39H0z" fill="#FFFFFF" fill-opacity=".15"/>
    <text x="384" y="1005" fill="#4A197B" font-family="Arial, sans-serif" font-size="24" font-weight="900" text-anchor="middle">${escapeXml(handle)}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png({ compressionLevel: 6 }).toBuffer();
}
