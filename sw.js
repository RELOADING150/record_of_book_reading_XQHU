/* ============================================================
   纸质书阅读记录 PWA · Service Worker（离线缓存 + 及时更新）
   ------------------------------------------------------------
   ★ 版本迭代规则（严格 X.0–X.5 规则，修改前必读；本文件不写当前版本号）★

一、版本号唯一来源与文件夹同步
       · 版本号格式为 X.Y（主版本.小版本，纯数字不带 V 前缀）。
       · 版本号唯一存放位置：index.html 的 <meta name="app-version" content="X.Y">。
         界面版本展示与 SW 注册地址 ./sw.js?v=... 都读取它，本文件（sw.js）不写当前版本号。
       · 文件夹名称与版本保持一致：版本文件夹名 = 版本号本身。
         例如版本为 1.0 时放在名为 1.0 的文件夹里；版本为 1.1 时放在名为 1.1 的文件夹里。
         （此处 1.0 / 1.1 仅为命名格式示例，实际以 index.html 的 meta 为准。）

   二、迭代步长（严格 X.0–X.5）
       · 小版本迭代：x.0 → x.1 → x.2 → x.3 → x.4 → x.5（每次小改动 +0.1，同一大版本最多到 .5；
         计算时用十分位整数运算如十分位 10→11 再格式化，避免 JS 浮点 3.3+0.1 尾差）。
         举例（仅格式示例）：5.0 → 5.1 → 5.2 → 5.3 → 5.4 → 5.5。
       · 大版本迭代：x.5 用完后（或遇到重大改版）进入下一个大版本，即 x.5 → (x+1).0，
         然后继续新的大版本小版本序列。举例（仅格式示例）：5.5 用完 → 6.0 → 6.1。
       · 严禁出现 x.6、x.10 这类超出 .5 的小版本号，严禁跳号（不得跳过中间小版本）。
       · 每次修改动作清单：
         1) 先复制当前版本文件夹为「新版本号同名文件夹」，只改副本，不改旧文件夹；
         2) 把副本 index.html 的 meta app-version 改为该版本号（与文件夹名完全一致）；
         3) 不在本文件写版本号，不新增第二个版本来源；
         4) 若发现 meta 版本号不符合上述规则、或与预期不符，停止修改并向用户报告请示。

   三、部署规则（GitHub Pages）
       · 部署时把新版本文件夹内全部 6 个文件（index.html、sw.js、manifest.json、
         icon-192.png、icon-512.png、robots.txt）一起覆盖上传到站点同一目录；
         不要只传 index.html，也不要在 GitHub 网页端单独手改个别文件（防止母本回退）。

   四、缓存隔离与更新策略
       · 缓存名带本应用独立前缀（books-）；启用时只清理本应用前缀旧缓存及自身历史缓存名，
         绝不清除同源下其他应用（起床打卡、影视档案等）或无关缓存。
       · 页面类请求（导航请求、目录 /、.html 路径）：网络优先（no-cache），拿到最新 HTML
         更新固定缓存键 './index.html'，断网回退缓存。预缓存用 cache:'reload' 拉最新文件。
       · 其他静态资源：缓存优先，未命中走网络并顺手缓存；跨域与非 GET 请求不拦截。
       · 用户记录存于 localStorage，不受 SW 缓存清理与版本迭代影响。
   ============================================================ */
'use strict';

var APP_CACHE_PREFIX = 'books-';
var CACHE_NAME = APP_CACHE_PREFIX + 'shell';

/* 仅用于一次性迁移清理本应用历史上的旧缓存名（不是当前版本号来源；不含其他应用用过的名字） */
var LEGACY_CACHE_NAMES = ['v05', 'v06'];

/* 仅列运行必需的核心文件；robots.txt 不参与离线运行，不放进预缓存以免单文件失败拖垮整包安装 */
var CORE_FILES = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

/* 安装：强制走网络拉取最新核心文件并写入当前缓存，完成后立即接管 */
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(CORE_FILES.map(function (file) {
        return new Request(file, { cache: 'reload' });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

/* 只清理属于本应用的旧缓存：本应用前缀旧缓存 或 明确列出的本应用历史缓存名 */
function isOwnOldCache(key) {
  if (key === CACHE_NAME) return false;
  if (key.indexOf(APP_CACHE_PREFIX) === 0) return true;
  return LEGACY_CACHE_NAMES.indexOf(key) !== -1;
}

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (isOwnOldCache(key)) return caches.delete(key);
        return undefined;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

/* 页面导航：网络优先，失败时回退固定键或当前请求缓存（严格链式 Promise，不落空） */
function handleNavigate(request) {
  return fetch(request, { cache: 'no-cache' }).then(function (response) {
    if (response && response.ok && response.type === 'basic') {
      var copy = response.clone();
      caches.open(CACHE_NAME).then(function (cache) {
        return cache.put('./index.html', copy);
      }).catch(function () { /* 写缓存失败不影响页面返回 */ });
    }
    return response;
  }).catch(function () {
    return caches.match('./index.html').then(function (hit) {
      if (hit) return hit;
      return caches.match(request).then(function (reqHit) {
        return reqHit || Response.error();
      });
    });
  });
}

/* 静态资源：缓存优先，没有再去网络取并顺手缓存 */
function handleAsset(request) {
  return caches.match(request, { ignoreSearch: true }).then(function (hit) {
    if (hit) return hit;
    return fetch(request).then(function (response) {
      if (response && response.ok && response.type === 'basic') {
        var copy = response.clone();
        caches.open(CACHE_NAME).then(function (cache) {
          return cache.put(request, copy);
        }).catch(function () { /* 写缓存失败不影响请求返回 */ });
      }
      return response;
    }).catch(function () {
      return Response.error();
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try { url = new URL(request.url); } catch (error) { return; }
  if (url.origin !== self.location.origin) return; /* 不拦截外部请求 */

  /* 页面类请求统一走网络优先：含地址栏导航、目录 / 与 .html 路径。
     关键：页内 fetch('./index.html') 的 mode 是 'cors' 而非 'navigate'，
     若落入 handleAsset 的缓存优先分支会被本地旧 HTML 截胡，导致线上版本比对失效！ */
  var isPageRequest = request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  if (isPageRequest) {
    event.respondWith(handleNavigate(request));
    return;
  }
  event.respondWith(handleAsset(request));
});
