const DB_NAME = 'noel-magic-cube-photos-v1';
const DB_VERSION = 2;
const STORE_LEGACY_SLOTS = 'slots';
const STORE_PHOTOS = 'photos';
const STORE_SETTINGS = 'settings';
export const MAX_STORED_PHOTOS = 36;

function generatePhotoId(seq = 0) {
  return `ph_${Date.now().toString(36)}_${seq.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * 基于浏览器原生 IndexedDB 的 100% 本地多照片持久化存储（支持多达 36 张）
 * - 支持追加添加、单张替换、编辑圣诞短寄语、单张删除与全部清空
 * - 保存全局适配模式（'cover' | 'contain'）与文件夹照片短寄语
 * - 平滑兼容升级旧版 v1 6 槽位数据，无 IndexedDB 时自动降级为内存存储永不报错
 */
export class LocalPhotoStore {
  constructor() {
    this.db = null;
    this.memoryPhotos = [];
    this.memorySettings = new Map([
      ['fitMode', 'cover'],
      ['folderCaptions', {}],
    ]);
  }

  async init() {
    if (typeof indexedDB === 'undefined') {
      return false;
    }

    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (event) => {
          const db = req.result;
          const tx = req.transaction;

          if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
            db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
          }

          let photosStore;
          if (!db.objectStoreNames.contains(STORE_PHOTOS)) {
            photosStore = db.createObjectStore(STORE_PHOTOS, { keyPath: 'id' });
          } else {
            photosStore = tx.objectStore(STORE_PHOTOS);
          }

          // 平稳迁移 v1 旧版 6 槽位自定义照片到动态 photos 表
          if (event.oldVersion < 2 && db.objectStoreNames.contains(STORE_LEGACY_SLOTS)) {
            try {
              const legacyStore = tx.objectStore(STORE_LEGACY_SLOTS);
              const legacyReq = legacyStore.getAll();
              legacyReq.onsuccess = () => {
                const legacyList = Array.isArray(legacyReq.result) ? legacyReq.result : [];
                legacyList
                  .filter((r) => r && r.blob instanceof Blob)
                  .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
                  .forEach((r, idx) => {
                    const now = (r.updatedAt || Date.now()) + idx;
                    photosStore.put({
                      id: generatePhotoId(idx),
                      blob: r.blob,
                      fileName: r.fileName || `photo-${idx + 1}`,
                      caption: typeof r.caption === 'string' ? r.caption.slice(0, 32) : '',
                      createdAt: now,
                      updatedAt: now,
                    });
                  });
              };
            } catch {
              // 忽略迁移异常，确保数据库平稳打开
            }
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      });
      return true;
    } catch (err) {
      console.warn('[PhotoStore] IndexedDB 不可用，将降级为当前会话内存保存：', err);
      this.db = null;
      return false;
    }
  }

  async _tx(storeName, mode, fn) {
    if (!this.db) return null;
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let result;
      try {
        result = fn(store);
      } catch (err) {
        reject(err);
        return;
      }
      if (result && typeof result.onsuccess !== 'undefined') {
        result.onsuccess = () => resolve(result.result);
        result.onerror = () => reject(result.error);
      } else {
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
      }
    });
  }

  async getAllPhotos() {
    if (!this.db) {
      return this.memoryPhotos.slice(0, MAX_STORED_PHOTOS).map((p) => ({ ...p }));
    }

    try {
      const records = await this._tx(STORE_PHOTOS, 'readonly', (store) => store.getAll());
      if (!Array.isArray(records)) return [];
      return records
        .filter((rec) => rec && rec.id && rec.blob instanceof Blob)
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
        .slice(0, MAX_STORED_PHOTOS);
    } catch (err) {
      console.warn('[PhotoStore] 读取本地照片列表失败：', err);
      return this.memoryPhotos.slice(0, MAX_STORED_PHOTOS);
    }
  }

  async addPhotos(items = []) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const baseTime = Date.now();
    const created = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || !(item.blob instanceof Blob)) continue;
      const rec = {
        id: generatePhotoId(i),
        blob: item.blob,
        fileName: item.fileName || `photo-${i + 1}`,
        caption: typeof item.caption === 'string' ? item.caption.slice(0, 32) : '',
        createdAt: baseTime + i,
        updatedAt: baseTime + i,
      };
      created.push(rec);
    }

    if (created.length === 0) return [];

    if (!this.db) {
      this.memoryPhotos.push(...created);
      if (this.memoryPhotos.length > MAX_STORED_PHOTOS) {
        this.memoryPhotos.length = MAX_STORED_PHOTOS;
      }
      return created;
    }

    try {
      await this._tx(STORE_PHOTOS, 'readwrite', (store) => {
        for (const rec of created) {
          store.put(rec);
        }
      });
    } catch (err) {
      console.warn('[PhotoStore] 批量保存照片失败，已回退内存存储：', err);
      this.memoryPhotos.push(...created);
    }
    return created;
  }

  async updatePhoto(id, patch = {}) {
    if (!id) return null;
    if (!this.db) {
      const found = this.memoryPhotos.find((p) => p.id === id);
      if (!found) return null;
      if (patch.blob instanceof Blob) found.blob = patch.blob;
      if (typeof patch.fileName === 'string') found.fileName = patch.fileName;
      if (typeof patch.caption === 'string') found.caption = patch.caption.slice(0, 32);
      found.updatedAt = Date.now();
      return { ...found };
    }

    try {
      const existing = await this._tx(STORE_PHOTOS, 'readonly', (store) => store.get(id));
      if (!existing) return null;
      const next = {
        ...existing,
        blob: patch.blob instanceof Blob ? patch.blob : existing.blob,
        fileName: typeof patch.fileName === 'string' ? patch.fileName : existing.fileName,
        caption: typeof patch.caption === 'string' ? patch.caption.slice(0, 32) : existing.caption,
        updatedAt: Date.now(),
      };
      await this._tx(STORE_PHOTOS, 'readwrite', (store) => {
        store.put(next);
      });
      return next;
    } catch (err) {
      console.warn('[PhotoStore] 更新单张照片失败：', err);
      return null;
    }
  }

  async deletePhoto(id) {
    if (!id) return;
    this.memoryPhotos = this.memoryPhotos.filter((p) => p.id !== id);
    if (!this.db) return;

    try {
      await this._tx(STORE_PHOTOS, 'readwrite', (store) => {
        store.delete(id);
      });
    } catch (err) {
      console.warn('[PhotoStore] 删除单张照片失败：', err);
    }
  }

  async clearAllPhotos() {
    this.memoryPhotos = [];
    if (!this.db) return;

    try {
      await this._tx(STORE_PHOTOS, 'readwrite', (store) => {
        store.clear();
      });
    } catch (err) {
      console.warn('[PhotoStore] 清空全部自定义照片失败：', err);
    }
  }

  async getFitMode() {
    if (!this.db) {
      return this.memorySettings.get('fitMode') || 'cover';
    }
    try {
      const rec = await this._tx(STORE_SETTINGS, 'readonly', (store) => store.get('fitMode'));
      if (rec && (rec.value === 'cover' || rec.value === 'contain')) {
        return rec.value;
      }
    } catch (err) {
      console.warn('[PhotoStore] 读取适配模式失败：', err);
    }
    return 'cover';
  }

  async setFitMode(mode) {
    const normalized = mode === 'contain' ? 'contain' : 'cover';
    this.memorySettings.set('fitMode', normalized);
    if (!this.db) return normalized;

    try {
      await this._tx(STORE_SETTINGS, 'readwrite', (store) => {
        store.put({ key: 'fitMode', value: normalized });
      });
    } catch (err) {
      console.warn('[PhotoStore] 保存适配模式失败：', err);
    }
    return normalized;
  }

  async getFolderCaptions() {
    if (!this.db) {
      return { ...(this.memorySettings.get('folderCaptions') || {}) };
    }
    try {
      const rec = await this._tx(STORE_SETTINGS, 'readonly', (store) => store.get('folderCaptions'));
      if (rec && rec.value && typeof rec.value === 'object') {
        return { ...rec.value };
      }
    } catch (err) {
      console.warn('[PhotoStore] 读取文件夹照片寄语失败：', err);
    }
    return {};
  }

  async setFolderCaption(key, caption) {
    if (!key) return;
    const map = await this.getFolderCaptions();
    const trimmed = typeof caption === 'string' ? caption.slice(0, 32) : '';
    if (trimmed) map[key] = trimmed;
    else delete map[key];
    this.memorySettings.set('folderCaptions', map);
    if (!this.db) return;
    try {
      await this._tx(STORE_SETTINGS, 'readwrite', (store) => {
        store.put({ key: 'folderCaptions', value: map });
      });
    } catch (err) {
      console.warn('[PhotoStore] 保存文件夹照片寄语失败：', err);
    }
  }
}

/**
 * 将 Blob / URL 异步解码为 HTMLImageElement（自动保留浏览器原生 EXIF 旋转方向）
 */
export function loadImageElement(source) {
  return new Promise((resolve, reject) => {
    if (!source) {
      resolve(null);
      return;
    }

    let objectUrl = null;
    const img = new Image();
    img.decoding = 'async';

    const cleanup = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    };

    img.onload = () => {
      cleanup();
      resolve(img);
    };
    img.onerror = () => {
      cleanup();
      reject(new Error('图片解码失败'));
    };

    if (source instanceof Blob) {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    } else if (typeof source === 'string') {
      img.src = source;
    } else {
      reject(new Error('不支持的图片数据源'));
    }
  });
}
