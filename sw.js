/*
 * Service worker của Hôm Nay: lưu sẵn các file của app để mở được khi không có mạng.
 *
 * Từ bản 1.5.1 (sửa lỗi L1): app chỉ chạy bằng TRỌN BỘ file của cùng một phiên bản.
 *  - Khi cài, service worker tải đủ mọi file và kiểm tra app.js, core.js có đúng số phiên bản VERSION dưới đây.
 *    Thiếu file hoặc lệch phiên bản thì huỷ cài; bản cũ vẫn chạy, lần mở sau thử lại.
 *  - Khi chạy, chỉ đọc file trong bộ của mình, không ghi đè lẻ từng file như trước.
 *  - Ra bản mới: tăng VERSION ở đây, APP_VERSION trong app.js và CORE_VERSION trong core.js cho giống nhau
 *    (trang tests/ báo lỗi nếu ba số này khác nhau).
 */
const VERSION = '1.6.1';
const CACHE = `homnay-${VERSION}`;
const INDEX = './index.html';
const ASSETS = [
  INDEX,
  './styles.css',
  './core.js',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];
// Dòng khai báo phiên bản trong từng file; phải khớp VERSION thì bộ file mới được dùng.
const STAMPS = {
  './app.js': /\bAPP_VERSION = '([^']+)'/,
  './core.js': /\bCORE_VERSION = '([^']+)'/,
};
const SCOPE = new URL('./', self.location).pathname;
const ASSET_PATHS = new Set(ASSETS.map((a) => new URL(a, self.location).pathname));

// Tải đủ mọi file trước, kiểm tra xong mới ghi vào bộ nhớ; ghi xong kiểm tra lại đủ chưa.
async function installAll() {
  const got = await Promise.all(ASSETS.map(async (url) => {
    const res = await fetch(new Request(url, { cache: 'reload' }));
    if (!res.ok || res.type !== 'basic' || res.redirected) throw new Error(`Không tải được ${url}`);
    const re = STAMPS[url];
    if (re) {
      const m = re.exec(await res.clone().text());
      if (!m || m[1] !== VERSION) throw new Error(`${url} là bản ${m ? m[1] : '?'}, cần ${VERSION}`);
    }
    return [url, res];
  }));
  // Bộ nhớ mang tên phiên bản nên bản đang chạy (tên khác) không bị đụng tới. Nếu ghi dở mà lỗi,
  // service worker này không được bật; lần cài sau ghi lại đủ, và bản sau nữa xoá bộ dở dang khi bật.
  const cache = await caches.open(CACHE);
  for (const [url, res] of got) await cache.put(url, res);
  const missing = [];
  for (const url of ASSETS) if (!(await cache.match(url))) missing.push(url);
  if (missing.length) throw new Error(`Thiếu ${missing.join(', ')}`);
}

self.addEventListener('install', (event) => {
  event.waitUntil(installAll().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('homnay-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Mở bằng bộ file đã lưu của phiên bản này. Không có trong bộ (hiếm) thì lấy từ mạng, không ghi vào bộ.
// Chỉ xử lý các file của app; mọi đường dẫn khác đi thẳng ra mạng như bình thường.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isPage = req.mode === 'navigate' && (url.pathname === SCOPE || url.pathname === `${SCOPE}index.html`);
  if (!isPage && !ASSET_PATHS.has(url.pathname)) return;

  const key = isPage ? INDEX : url.pathname;
  event.respondWith(
    caches.open(CACHE)
      .then((cache) => cache.match(key, { ignoreSearch: true }))
      .then((hit) => hit || fetch(req))
  );
});
