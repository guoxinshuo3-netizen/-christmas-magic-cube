const DB_NAME = 'noel-magic-cube-photos-v1';
const DB_VERSION = 1;
const STORE_SLOTS = 'slots';
const STORE_SETTINGS = 'settings';
const SLOT_COUNT = 6;

/**
 * 基于浏览器原生 IndexedDB 的 100% 本地照片持久化存储
 * - 保存 6 个礼盒内壁槽位（0..5）的用户照片 Blob、文件名与自定义短寄语
 * - 保存全局适配模式（'cover' | 'contain'）
 * - 如浏览器禁用 IndexedDB，则自动降级为内存存储，保证永不报错
 */
export class LocalPhotoStore {
  constructor() {
    this.db = null;
    this.memorySlots = new Map();
    this.memorySettings = new Map([['fitMode', 'cover']]);
  }

  async init() {
    if (typeof indexedDB === 'undefined') {
      return false;
    }

    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_SLOTS)) {
            db.createObjectStore(STORE_SLOTS, { keyPath: 'index' });
          }
          if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
            db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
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

  async getAllSlots() {
    const slots = Array.from({ length: SLOT_COUNT }, () => null);
    if (!this.db) {
      for (const [idx, val] of this.memorySlots.entries()) {
        if (idx >= 0 && idx < SLOT_COUNT) slots[idx] = { ...val };
      }
      return slots;
    }

    try {
      const records = await this._tx(STORE_SLOTS, 'readonly', (store) => store.getAll());
      if (Array.isArray(records)) {
        for (const rec of records) {
          if (rec && Number.isInteger(rec.index) && rec.index >= 0 && rec.index < SLOT_COUNT) {
            slots[rec.index] = rec;
          }
        }
      }
    } catch (err) {
      console.warn('[PhotoStore] 读取本地照片槽位失败：', err);
    }
    return slots;
  }

  async saveSlot(index, { blob = null, fileName = '', caption = '' } = {}) {
    if (!Number.isInteger(index) || index < 0 || index >= SLOT_COUNT) return null;
    const record = {
      index,
      blob: blob || null,
      fileName: fileName || '',
      caption: typeof caption === 'string' ? caption.slice(0, 32) : '',
      updatedAt: Date.now(),
    };

    if (!this.db) {
      this.memorySlots.set(index, record);
      return record;
    }

    try {
      await this._tx(STORE_SLOTS, 'readwrite', (store) => {
        store.put(record);
      });
    } catch (err) {
      console.warn('[PhotoStore] 保存照片失败，已回退内存存储：', err);
      this.memorySlots.set(index, record);
    }
    return record;
  }

  async clearSlot(index) {
    if (!Number.isInteger(index) || index < 0 || index >= SLOT_COUNT) return;
    this.memorySlots.delete(index);
    if (!this.db) return;

    try {
      await this._tx(STORE_SLOTS, 'readwrite', (store) => {
        store.delete(index);
      });
    } catch (err) {
      console.warn('[PhotoStore] 清除单面照片失败：', err);
    }
  }

  async clearAllSlots() {
    this.memorySlots.clear();
    if (!this.db) return;

    try {
      await this._tx(STORE_SLOTS, 'readwrite', (store) => {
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
    img.onerror = (err) => {
      cleanup();
      reject(err || new Error('图片解码失败'));
    };

    if (source instanceof Blob) {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    } else if (typeof source === 'string') {
      img.src = source;
    } else {
      resolve(null);
    }
  });
}
