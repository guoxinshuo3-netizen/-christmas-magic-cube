import { CubeScene } from './cube-scene.js';
import { HandTracker } from './hand-tracker.js';
import { ChristmasSoundFX } from './sound-fx.js';
import { LocalPhotoStore, loadImageElement } from './photo-store.js';
import { createDefaultCardPreviewUrl } from './christmas-textures.js';

const PHOTO_FACE_LABELS = [
  '01 · 正面',
  '02 · 背面',
  '03 · 右面',
  '04 · 左面',
  '05 · 顶面（蝴蝶结）',
  '06 · 底面',
];
// file:// 协议下直接交给内联提示弹窗，不初始化 3D/摄像头
if (window.location.protocol !== 'file:') {
  initApp();
}

function initApp() {
  const els = {
    canvas: document.getElementById('scene-canvas'),
    statusPill: document.getElementById('status-pill'),
    statusText: document.getElementById('status-text'),
    fpsValue: document.getElementById('fps-value'),
    opennessPercent: document.getElementById('openness-percent'),
    opennessBar: document.getElementById('openness-progressbar'),
    opennessFill: document.getElementById('openness-fill'),
    opennessGlow: document.getElementById('openness-glow'),
    btnGestureGuide: document.getElementById('btn-gesture-guide'),
    gestureGuideCard: document.getElementById('gesture-guide-card'),
    gestureToast: document.getElementById('gesture-toast'),
    gestureToastIcon: document.getElementById('gesture-toast-icon'),
    gestureToastTitle: document.getElementById('gesture-toast-title'),
    gestureToastSub: document.getElementById('gesture-toast-sub'),
    btnTheme: document.getElementById('btn-theme'),
    btnThemeLabel: document.getElementById('btn-theme-label'),
    btnSound: document.getElementById('btn-sound'),
    btnSoundLabel: document.getElementById('btn-sound-label'),
    btnImmersive: document.getElementById('btn-immersive'),
    btnImmersiveExit: document.getElementById('btn-immersive-exit'),
    btnCamera: document.getElementById('btn-camera'),
    btnCameraLabel: document.getElementById('btn-camera-label'),
    btnCloseCube: document.getElementById('btn-close-cube'),
    btnOpenCube: document.getElementById('btn-open-cube'),
    btnFirework: document.getElementById('btn-firework'),
    btnPhotos: document.getElementById('btn-photos'),
    photoCountBadge: document.getElementById('photo-count-badge'),
    photoModal: document.getElementById('photo-modal'),
    photoModalBackdrop: document.getElementById('photo-modal-backdrop'),
    btnPhotoModalClose: document.getElementById('btn-photo-modal-close'),
    btnPhotoImportAll: document.getElementById('btn-photo-import-all'),
    btnFitCover: document.getElementById('btn-fit-cover'),
    btnFitContain: document.getElementById('btn-fit-contain'),
    btnPhotoClearAll: document.getElementById('btn-photo-clear-all'),
    photoSlotsGrid: document.getElementById('photo-slots-grid'),
    photoInputMulti: document.getElementById('photo-input-multi'),
    photoInputSingle: document.getElementById('photo-input-single'),
    photoDropOverlay: document.getElementById('photo-drop-overlay'),
    manualSlider: document.getElementById('manual-slider'),
    sliderValue: document.getElementById('slider-value'),
    toggleFollow: document.getElementById('toggle-follow'),
    togglePip: document.getElementById('toggle-pip'),
    pipPanel: document.getElementById('pip-panel'),
    pipOverlayMsg: document.getElementById('pip-overlay-msg'),
    delegateBadge: document.getElementById('delegate-badge'),
    btnPipHide: document.getElementById('btn-pip-hide'),
    btnPipRestore: document.getElementById('btn-pip-restore'),
    cameraVideo: document.getElementById('camera-video'),
    skeletonCanvas: document.getElementById('skeleton-canvas'),
    toastBanner: document.getElementById('toast-banner'),
    toastTitle: document.getElementById('toast-title'),
    toastMessage: document.getElementById('toast-message'),
    toastClose: document.getElementById('toast-close'),
  };

  const state = {
    cameraRunning: false,
    cameraBusy: false,
    pipVisible: els.togglePip.checked,
    guideOpen: false,
    photoModalOpen: false,
    photoFitMode: 'cover',
    immersive: false,
    theme: 'crimson', // crimson | aurora
    handState: 'idle',
    manualTarget: 0,
    isSliderDragging: false,
    manualOverrideUntil: 0,
    lastStatusKey: '',
    prevGesture: 'idle',
    lastWandSoundPos: null,
  };

  let toastTimer = 0;
  let gestureToastTimer = 0;

  function showToast(title, message, autoHideMs = 7000) {
    els.toastTitle.textContent = title;
    els.toastMessage.textContent = message;
    els.toastBanner.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    if (autoHideMs > 0) {
      toastTimer = window.setTimeout(() => {
        els.toastBanner.classList.add('hidden');
      }, autoHideMs);
    }
  }

  function hideToast() {
    els.toastBanner.classList.add('hidden');
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = 0;
    }
  }

  function updateStatusPill(pillState, text) {
    const key = `${pillState}|${text}`;
    if (state.lastStatusKey === key) return;
    state.lastStatusKey = key;
    els.statusPill.dataset.state = pillState;
    els.statusText.textContent = text;
  }

  els.toastClose?.addEventListener('click', hideToast);

  let cubeScene;
  try {
    cubeScene = new CubeScene(els.canvas);
  } catch (err) {
    console.error('[Main] 3D 礼盒 WebGL 初始化失败：', err);
    updateStatusPill('error', '3D 渲染初始化失败');
    showToast(
      '3D 礼盒初始化失败',
      `当前浏览器或显卡环境未能启动 WebGL 渲染（${err?.message || 'WebGL 初始化异常'}）。请尝试使用最新版 Chrome / Edge / Safari 浏览器，或检查浏览器是否已开启「硬件加速」。`,
      0
    );
    return;
  }
  const soundFX = new ChristmasSoundFX();

  const photoStore = new LocalPhotoStore();
  const photoSlots = PHOTO_FACE_LABELS.map((label, index) => ({
    index,
    label,
    customBlob: null,
    customName: '',
    folderUrl: null,
    folderName: '',
    caption: '',
    previewUrl: null,
  }));
  const defaultCardPreviews = Array(6).fill(null);
  const captionTimers = Array(6).fill(0);
  const slotCardRefs = [];
  let pendingSingleSlot = null;
  let dragDepth = 0;

  // 在用户首次点击任意按钮/滑块时安全解锁 Web Audio（遵守浏览器自动播放策略）
  function ensureAudioUnlocked() {
    if (soundFX.isEnabled()) {
      soundFX.unlock();
    }
  }
  /**
   * 顶部中央极克制魔法手势触发横幅（浮现 1.8s 后优雅淡出）
   */
  function showGestureToast(icon, title, sub = '', durationMs = 1800) {
    if (!els.gestureToast) return;
    els.gestureToastIcon.textContent = icon;
    els.gestureToastTitle.textContent = title;
    els.gestureToastSub.textContent = sub;
    els.gestureToastSub.style.display = sub ? '' : 'none';
    els.gestureToast.setAttribute('aria-hidden', 'false');
    els.gestureToast.classList.add('visible');

    if (gestureToastTimer) clearTimeout(gestureToastTimer);
    gestureToastTimer = window.setTimeout(() => {
      els.gestureToast.classList.remove('visible');
      els.gestureToast.setAttribute('aria-hidden', 'true');
      gestureToastTimer = 0;
    }, durationMs);
  }

  function setGuideOpen(open) {
    state.guideOpen = Boolean(open);
    els.btnGestureGuide.setAttribute('aria-expanded', String(state.guideOpen));
    els.btnGestureGuide.classList.toggle('active', state.guideOpen);
    els.gestureGuideCard.classList.toggle('hidden', !state.guideOpen);
  }

  function formatCameraError(err) {
    const name = err?.name || err?.code || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        title: '摄像头权限未授予',
        message: '请在浏览器地址栏允许访问摄像头后重试；当前仍可使用下方滑块与快捷键完整体验圣夜礼盒与礼花特效。',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        title: '未检测到可用摄像头',
        message: '未在当前设备找到摄像头硬件；您可以直接拖动下方开合滑块或点击「✨ 礼花 / 拆开」欣赏奇境。',
      };
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return {
        title: '摄像头被其他程序占用',
        message: '请关闭正在使用摄像头的软件（如会议软件、录屏工具等）后重试；手动控制模式依然可用。',
      };
    }
    if (name === 'UNSUPPORTED_MEDIA' || name === 'SecurityError') {
      return {
        title: '无法访问摄像头接口',
        message: '请确保通过「启动体验.bat」启动的 http://localhost 地址打开页面，并使用最新版 Chrome / Edge 浏览器。',
      };
    }
    return {
      title: '摄像头或手势模型初始化失败',
      message: `${err?.message || '未知错误'}。您仍可通过下方滑块、鼠标拖拽与 F/W 快捷键体验圣夜奇境礼盒。`,
    };
  }

  function syncPipVisibility() {
    if (!state.cameraRunning) {
      els.pipPanel.classList.add('hidden');
      els.btnPipRestore.classList.add('hidden');
      return;
    }

    if (state.pipVisible) {
      els.pipPanel.classList.remove('hidden');
      els.btnPipRestore.classList.add('hidden');
    } else {
      els.pipPanel.classList.add('hidden');
      els.btnPipRestore.classList.remove('hidden');
    }
  }

  function updateCameraButton() {
    if (state.cameraBusy) {
      els.btnCamera.disabled = true;
      els.btnCamera.classList.remove('active');
      els.btnCameraLabel.textContent = '模型加载中…';
      return;
    }

    els.btnCamera.disabled = false;
    if (state.cameraRunning) {
      els.btnCamera.classList.add('active');
      els.btnCameraLabel.textContent = '关闭摄像头';
    } else {
      els.btnCamera.classList.remove('active');
      els.btnCameraLabel.textContent = '开启摄像头';
    }
  }

  function setTheme(nextTheme) {
    state.theme = nextTheme === 'aurora' ? 'aurora' : 'crimson';
    document.documentElement.dataset.theme = state.theme;
    cubeScene.setTheme(state.theme);
    els.btnThemeLabel.textContent = state.theme === 'aurora' ? '极光冰雪' : '红金暖夜';
    soundFX.playThemeSwitch(state.theme);
  }

  function syncSoundButton() {
    const enabled = soundFX.isEnabled();
    els.btnSound.classList.toggle('active', enabled);
    els.btnSound.setAttribute('aria-pressed', String(enabled));
    els.btnSoundLabel.textContent = enabled ? '铃音开' : '已静音';
  }

  function setImmersive(enabled) {
    state.immersive = Boolean(enabled);
    document.body.classList.toggle('immersive', state.immersive);
    els.btnImmersiveExit.classList.toggle('hidden', !state.immersive);
    if (state.immersive && state.guideOpen) {
      setGuideOpen(false);
    }
  }

  function setManualOpenness(value, pauseHandMs = 2200) {
    const clamped = Math.max(0, Math.min(1, value));
    state.manualTarget = clamped;
    cubeScene.setTargetOpenness(clamped);

    const pct = Math.round(clamped * 100);
    els.manualSlider.value = String(pct);
    els.sliderValue.textContent = `${pct}%`;

    if (state.cameraRunning) {
      state.manualOverrideUntil = performance.now() + pauseHandMs;
    }
  }

  function triggerManualFirework(sourceSub = '星尘绽放') {
    ensureAudioUnlocked();
    cubeScene.triggerFirework(null, 1.08);
    soundFX.playFirework(1.0);
    showGestureToast('🎆', '圣诞星尘礼花', sourceSub);
  }

  function triggerManualSnowGust(direction = 1, sourceSub = '冬夜旋流') {
    ensureAudioUnlocked();
    cubeScene.triggerSwipeGust(direction, 1.15);
    soundFX.playSnowGust(direction);
    showGestureToast('❄️', '暴雪旋风 · 华丽流转', sourceSub);
  }

  function clearHandSceneStates() {
    cubeScene.setHandPose(null, false);
    cubeScene.setMagicWand(null, false);
    cubeScene.setTwoFingerRotate(0, 0, false);
    cubeScene.setHandZoom(1.0, false);
    state.prevGesture = 'idle';
    state.lastWandSoundPos = null;
  }

  const handTracker = new HandTracker({
    videoEl: els.cameraVideo,
    canvasEl: els.skeletonCanvas,
    onDelegate: (delegate) => {
      els.delegateBadge.textContent = delegate || '--';
    },
    onUpdate: (frame) => {
      if (!state.cameraRunning) return;

      const now = performance.now();
      const manualOverrideActive = state.isSliderDragging || now < state.manualOverrideUntil;

      if (frame.state === 'detected' || frame.state === 'holding') {
        state.handState = frame.state;
        els.pipOverlayMsg.classList.add('hidden-msg');

        // 1. 同步开合度（特殊手势期间 HandTracker 已自动锁定 frame.openness，无抖动）
        if (!manualOverrideActive) {
          cubeScene.setTargetOpenness(frame.openness);
          const pct = Math.round(frame.openness * 100);
          els.manualSlider.value = String(pct);
          els.sliderValue.textContent = `${pct}%`;
        }

        // 2. ✌️ 双指上下左右 360° 自由转动礼盒
        if (frame.twoFingerActive) {
          cubeScene.setTwoFingerRotate(
            frame.twoFingerDelta?.x || 0,
            frame.twoFingerDelta?.y || 0,
            true
          );
          if (state.prevGesture !== 'two_finger_rotate') {
            showGestureToast('✌️', '双指 360° 控转', '上下左右自由翻转礼盒', 1650);
          }
        } else {
          cubeScene.setTwoFingerRotate(0, 0, false);
        }

        // 3. ☝️ 食指魔法棒 & 3D 星尘尾迹
        if (frame.wandActive && frame.wandPos) {
          cubeScene.setMagicWand(frame.wandPos, true);
          if (state.prevGesture !== 'wand') {
            showGestureToast('🪄', '食指魔法棒', '挥动绘制 3D 星尘尾迹', 1650);
            state.lastWandSoundPos = { ...frame.wandPos };
          } else if (state.lastWandSoundPos) {
            const moved = Math.hypot(
              frame.wandPos.x - state.lastWandSoundPos.x,
              frame.wandPos.y - state.lastWandSoundPos.y
            );
            if (moved > 0.018) {
              soundFX.playWandSparkle();
              state.lastWandSoundPos = { ...frame.wandPos };
            }
          }
        } else {
          cubeScene.setMagicWand(null, false);
          state.lastWandSoundPos = null;
        }

        // 4. 🙌 双手全息缩放
        cubeScene.setHandZoom(frame.twoHandZoom, frame.twoHandActive);

        // 5. 常规掌心跟随旋转（魔法棒与双指控转模式下自动退让）
        cubeScene.setHandPose(frame.palm, true);

        // 6. 处理一次性魔法事件（礼花 / 主题切换 / 挥手暴雪 / 双掌盛典爆发）
        if (Array.isArray(frame.events) && frame.events.length > 0) {
          for (const ev of frame.events) {
            if (ev.type === 'firework') {
              cubeScene.triggerFirework(ev.origin || null, 1.1);
              soundFX.playFirework(1.0);
              showGestureToast('🎆', '圣诞星尘礼花', 'OK 捏合触发');
            } else if (ev.type === 'toggle_theme') {
              const nextTheme = state.theme === 'crimson' ? 'aurora' : 'crimson';
              setTheme(nextTheme);
              showGestureToast(
                '👍',
                nextTheme === 'aurora' ? '主题已切换 · 极光冰雪' : '主题已切换 · 红金暖夜',
                '竖大拇指隔空触发'
              );
            } else if (ev.type === 'swipe') {
              cubeScene.triggerSwipeGust(ev.direction, ev.speed || 1.15);
              soundFX.playSnowGust(ev.direction);
              showGestureToast(
                '❄️',
                ev.direction > 0 ? '暴雪旋风 · 顺势流转' : '暴雪旋风 · 逆风飞旋',
                '快速挥手触发'
              );
            } else if (ev.type === 'grand_burst') {
              cubeScene.triggerGrandBurst();
              soundFX.playGrandBurst();
              showGestureToast('🙌', '圣夜盛典爆发', '双掌全绽 · 三连礼花与极光涌动', 2100);
            }
          }
        }

        // 7. 顶部状态胶囊语义化反馈
        if (frame.gesture === 'two_finger_rotate') {
          updateStatusPill('magic', '✌️ 双指控转 · 360° 翻转');
        } else if (frame.gesture === 'wand') {
          updateStatusPill('magic', '🪄 食指魔法棒 · 星尘绘光');
        } else if (frame.gesture === 'pinch_firework') {
          updateStatusPill('magic', '👌 OK 捏合 · 礼花蓄力');
        } else if (frame.gesture === 'thumbs_up_theme') {
          updateStatusPill('magic', '👍 竖大拇指 · 切换主题');
        } else if (frame.gesture === 'two_hand') {
          if (frame.chargeType === 'grand_burst' && frame.chargeProgress > 0.08) {
            updateStatusPill('magic', '🙌 双掌全绽 · 盛典蓄力中');
          } else {
            updateStatusPill('magic', `🙌 双手全息 · ${(frame.twoHandZoom || 1).toFixed(2)}× 缩放`);
          }
        } else if (frame.openness < 0.18) {
          updateStatusPill('fist', '握拳 · 礼盒封缄');
        } else if (frame.openness > 0.78) {
          updateStatusPill('tracking', '掌心绽放 · 奇境显现');
        } else {
          updateStatusPill('tracking', '手势追踪中 · 自由启封');
        }

        state.prevGesture = frame.gesture;
      } else {
        state.handState = 'lost';
        els.pipOverlayMsg.textContent = '未检测到手部，请将手放入画面';
        els.pipOverlayMsg.classList.remove('hidden-msg');
        clearHandSceneStates();
        updateStatusPill('lost', '未检测到手部');
      }
    },
  });

  async function toggleCamera() {
    ensureAudioUnlocked();
    if (state.cameraBusy) return;

    if (state.cameraRunning) {
      handTracker.stop();
      state.cameraRunning = false;
      state.handState = 'idle';
      clearHandSceneStates();
      updateCameraButton();
      syncPipVisibility();
      updateStatusPill('idle', '手动体验模式');
      return;
    }

    hideToast();
    state.cameraBusy = true;
    state.handState = 'loading';
    updateCameraButton();
    updateStatusPill('loading', '正在加载双手手势模型与摄像头…');

    try {
      await handTracker.start();
      state.cameraRunning = true;
      state.cameraBusy = false;
      state.handState = 'lost';
      els.pipOverlayMsg.textContent = '等待检测到手部…';
      els.pipOverlayMsg.classList.remove('hidden-msg');
      updateCameraButton();
      syncPipVisibility();
      updateStatusPill('lost', '摄像头已开启 · 支持单/双手魔法');
    } catch (err) {
      console.error('[Main] 启动摄像头失败：', err);
      handTracker.stop();
      state.cameraRunning = false;
      state.cameraBusy = false;
      state.handState = 'error';
      clearHandSceneStates();
      updateCameraButton();
      syncPipVisibility();
      updateStatusPill('error', '摄像头不可用 · 已切回手动模式');
      const friendly = formatCameraError(err);
      showToast(friendly.title, friendly.message);
    }
  }

  // 事件绑定
  els.btnCamera.addEventListener('click', toggleCamera);

  els.btnGestureGuide.addEventListener('click', () => {
    setGuideOpen(!state.guideOpen);
  });

  // 点击画布空白处自动收起已展开的手势图鉴，保持舞台纯粹
  els.canvas.addEventListener('pointerdown', () => {
    ensureAudioUnlocked();
    if (state.guideOpen) {
      setGuideOpen(false);
    }
  });

  els.btnTheme.addEventListener('click', () => {
    ensureAudioUnlocked();
    setTheme(state.theme === 'crimson' ? 'aurora' : 'crimson');
  });

  els.btnSound.addEventListener('click', () => {
    const next = !soundFX.isEnabled();
    soundFX.setEnabled(next);
    syncSoundButton();
    if (next) {
      soundFX.playThemeSwitch(state.theme);
    }
  });

  els.btnImmersive.addEventListener('click', () => {
    setImmersive(true);
  });

  els.btnImmersiveExit.addEventListener('click', () => {
    setImmersive(false);
  });

  els.btnCloseCube.addEventListener('click', () => {
    ensureAudioUnlocked();
    setManualOpenness(0);
    if (!state.cameraRunning) {
      updateStatusPill('idle', '手动模式 · 礼盒封缄');
    }
  });

  els.btnOpenCube.addEventListener('click', () => {
    ensureAudioUnlocked();
    setManualOpenness(1);
    if (!state.cameraRunning) {
      updateStatusPill('idle', '手动模式 · 奇境绽放');
    }
  });

  els.btnFirework.addEventListener('click', () => {
    triggerManualFirework('快捷按钮触发');
  });

  els.manualSlider.addEventListener('pointerdown', () => {
    ensureAudioUnlocked();
    state.isSliderDragging = true;
  });

  const endSliderDrag = () => {
    if (!state.isSliderDragging) return;
    state.isSliderDragging = false;
    if (state.cameraRunning) {
      state.manualOverrideUntil = performance.now() + 1400;
    }
  };
  window.addEventListener('pointerup', endSliderDrag);
  window.addEventListener('pointercancel', endSliderDrag);

  els.manualSlider.addEventListener('input', (e) => {
    ensureAudioUnlocked();
    const raw = Number.parseFloat(e.target.value) / 100;
    setManualOpenness(raw, 1600);
    if (!state.cameraRunning) {
      if (raw < 0.05) {
        updateStatusPill('idle', '手动模式 · 礼盒封缄');
      } else if (raw > 0.95) {
        updateStatusPill('idle', '手动模式 · 奇境绽放');
      } else {
        updateStatusPill('idle', '手动体验模式');
      }
    }
  });

  els.toggleFollow.addEventListener('change', (e) => {
    cubeScene.setHandFollowEnabled(e.target.checked);
  });

  els.togglePip.addEventListener('change', (e) => {
    state.pipVisible = e.target.checked;
    syncPipVisibility();
  });

  els.btnPipHide.addEventListener('click', () => {
    state.pipVisible = false;
    els.togglePip.checked = false;
    syncPipVisibility();
  });

  els.btnPipRestore.addEventListener('click', () => {
    state.pipVisible = true;
    els.togglePip.checked = true;
    syncPipVisibility();
  });

  // =========================================================================
  // 六面 3D 鎏金相框画廊：双通道照片加载（IndexedDB + photos/ 目录 + 全局拖拽）
  // =========================================================================
  function isImageFile(file) {
    if (!file) return false;
    if (file.type && file.type.startsWith('image/')) return true;
    return /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name || '');
  }

  function refreshSlotPreviewUrl(slot) {
    if (slot.previewUrl) {
      URL.revokeObjectURL(slot.previewUrl);
      slot.previewUrl = null;
    }
    if (slot.customBlob instanceof Blob) {
      slot.previewUrl = URL.createObjectURL(slot.customBlob);
    }
  }

  function getDefaultPreviewUrl(index) {
    if (!defaultCardPreviews[index]) {
      defaultCardPreviews[index] = createDefaultCardPreviewUrl(index, 240);
    }
    return defaultCardPreviews[index];
  }

  function updatePhotoCountBadge() {
    if (!els.photoCountBadge) return;
    const activeCount = photoSlots.filter((s) => Boolean(s.customBlob || s.folderUrl)).length;
    els.photoCountBadge.textContent = String(activeCount);
    els.photoCountBadge.classList.toggle('hidden', activeCount === 0);
  }

  function syncFitModeButtons() {
    els.btnFitCover?.classList.toggle('active', state.photoFitMode === 'cover');
    els.btnFitContain?.classList.toggle('active', state.photoFitMode === 'contain');
    for (const ref of slotCardRefs) {
      if (!ref) continue;
      ref.thumbBtn.classList.toggle('fit-contain', state.photoFitMode === 'contain');
    }
  }

  function syncSlotCardUI(index) {
    const slot = photoSlots[index];
    const ref = slotCardRefs[index];
    if (!slot || !ref) return;

    let sourceType = 'default';
    let sourceLabel = '默认插画';
    let thumbSrc = getDefaultPreviewUrl(index);
    if (slot.customBlob && slot.previewUrl) {
      sourceType = 'custom';
      sourceLabel = '自定义';
      thumbSrc = slot.previewUrl;
    } else if (slot.folderUrl) {
      sourceType = 'folder';
      sourceLabel = '文件夹';
      thumbSrc = slot.folderUrl;
    }

    ref.sourceTag.dataset.source = sourceType;
    ref.sourceTag.textContent = sourceLabel;
    if (ref.thumbImg.src !== thumbSrc) {
      ref.thumbImg.src = thumbSrc;
    }
    ref.thumbBtn.classList.toggle('fit-contain', state.photoFitMode === 'contain' && sourceType !== 'default');
    ref.clearBtn.classList.toggle('hidden', !slot.customBlob && !slot.caption);
    if (document.activeElement !== ref.captionInput) {
      ref.captionInput.value = slot.caption || '';
    }
  }

  function ensurePhotoSlotsGridBuilt() {
    if (!els.photoSlotsGrid || slotCardRefs.length > 0) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < photoSlots.length; i++) {
      const slot = photoSlots[i];
      const card = document.createElement('article');
      card.className = 'photo-slot-card';

      const head = document.createElement('div');
      head.className = 'photo-slot-head';
      const label = document.createElement('span');
      label.className = 'photo-slot-label';
      label.textContent = slot.label;
      const sourceTag = document.createElement('span');
      sourceTag.className = 'photo-source-tag';
      sourceTag.dataset.source = 'default';
      sourceTag.textContent = '默认插画';
      head.append(label, sourceTag);

      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'photo-slot-thumb-btn';
      thumbBtn.title = `点击为「${slot.label}」更换照片`;
      const thumbImg = document.createElement('img');
      thumbImg.className = 'photo-slot-thumb';
      thumbImg.alt = `${slot.label} 相框预览`;
      const hoverMask = document.createElement('span');
      hoverMask.className = 'photo-slot-hover-mask';
      hoverMask.textContent = '点击更换照片';
      thumbBtn.append(thumbImg, hoverMask);
      thumbBtn.addEventListener('click', () => {
        pendingSingleSlot = i;
        els.photoInputSingle.value = '';
        els.photoInputSingle.click();
      });

      const captionInput = document.createElement('input');
      captionInput.type = 'text';
      captionInput.className = 'photo-slot-caption';
      captionInput.maxLength = 24;
      captionInput.placeholder = '输入一行圣诞寄语（可选）';
      captionInput.setAttribute('aria-label', `${slot.label} 寄语`);
      captionInput.addEventListener('input', () => {
        const nextCaption = captionInput.value.slice(0, 24);
        slot.caption = nextCaption;
        if (captionTimers[i]) clearTimeout(captionTimers[i]);
        captionTimers[i] = window.setTimeout(async () => {
          captionTimers[i] = 0;
          if (slot.customBlob || slot.caption.trim()) {
            await photoStore.saveSlot(i, {
              blob: slot.customBlob,
              fileName: slot.customName,
              caption: slot.caption,
            });
          } else {
            await photoStore.clearSlot(i);
          }
          await applyFacePhoto(i);
        }, 220);
      });

      const actions = document.createElement('div');
      actions.className = 'photo-slot-actions';
      const changeBtn = document.createElement('button');
      changeBtn.type = 'button';
      changeBtn.className = 'photo-slot-btn';
      changeBtn.textContent = '换图';
      changeBtn.addEventListener('click', () => {
        pendingSingleSlot = i;
        els.photoInputSingle.value = '';
        els.photoInputSingle.click();
      });

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'photo-slot-btn photo-slot-btn-clear hidden';
      clearBtn.textContent = '清除';
      clearBtn.title = '清除自定义照片并恢复文件夹照片或默认插画';
      clearBtn.addEventListener('click', async () => {
        await clearSinglePhotoSlot(i);
      });
      actions.append(changeBtn, clearBtn);

      card.append(head, thumbBtn, captionInput, actions);
      frag.appendChild(card);
      slotCardRefs[i] = { card, sourceTag, thumbBtn, thumbImg, captionInput, clearBtn };
    }
    els.photoSlotsGrid.appendChild(frag);
  }

  async function applyFacePhoto(index) {
    const slot = photoSlots[index];
    if (!slot) return;
    const source = slot.customBlob || slot.folderUrl || null;
    let imgEl = null;
    if (source) {
      try {
        imgEl = await loadImageElement(source);
      } catch (err) {
        console.warn(`[PhotoGallery] 面 ${index} 图片加载失败，已回退默认插画：`, err);
        imgEl = null;
      }
    }
    cubeScene.setFacePhoto(index, imgEl, {
      fitMode: state.photoFitMode,
      caption: slot.caption,
    });
    syncSlotCardUI(index);
    updatePhotoCountBadge();
  }

  async function applyAllFacePhotos() {
    await Promise.all(photoSlots.map((slot) => applyFacePhoto(slot.index)));
  }

  async function clearSinglePhotoSlot(index) {
    const slot = photoSlots[index];
    if (!slot) return;
    if (captionTimers[index]) {
      clearTimeout(captionTimers[index]);
      captionTimers[index] = 0;
    }
    slot.customBlob = null;
    slot.customName = '';
    slot.caption = '';
    refreshSlotPreviewUrl(slot);
    await photoStore.clearSlot(index);
    await applyFacePhoto(index);
    showGestureToast('🖼️', `已恢复「${slot.label}」`, slot.folderUrl ? '已切回 photos/ 文件夹照片' : '已恢复默认圣诞插画');
  }

  async function clearAllCustomPhotos() {
    for (let i = 0; i < photoSlots.length; i++) {
      if (captionTimers[i]) {
        clearTimeout(captionTimers[i]);
        captionTimers[i] = 0;
      }
      photoSlots[i].customBlob = null;
      photoSlots[i].customName = '';
      photoSlots[i].caption = '';
      refreshSlotPreviewUrl(photoSlots[i]);
    }
    await photoStore.clearAllSlots();
    await applyAllFacePhotos();
    showGestureToast('✦', '已清空自定义照片', '已恢复文件夹照片或默认插画');
  }

  async function importPhotoFiles(fileList, targetIndex = null) {
    const files = Array.from(fileList || []).filter(isImageFile);
    if (files.length === 0) {
      showToast('未识别到图片文件', '请拖入或选择 .jpg / .png / .webp / .gif / .avif 格式的照片。', 4500);
      return;
    }

    let targets = [];
    if (Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < photoSlots.length) {
      targets = [{ slotIndex: targetIndex, file: files[0] }];
    } else {
      // 优先填充还没有网页自定义照片的空槽位，其余再按顺序替换（最多 6 张）
      const emptyIndices = [];
      const occupiedIndices = [];
      for (const s of photoSlots) {
        if (!s.customBlob) emptyIndices.push(s.index);
        else occupiedIndices.push(s.index);
      }
      const order = [...emptyIndices, ...occupiedIndices];
      const count = Math.min(files.length, photoSlots.length);
      for (let i = 0; i < count; i++) {
        targets.push({ slotIndex: order[i], file: files[i] });
      }
    }

    for (const { slotIndex, file } of targets) {
      const slot = photoSlots[slotIndex];
      slot.customBlob = file;
      slot.customName = file.name || `photo-${slotIndex + 1}`;
      refreshSlotPreviewUrl(slot);
      await photoStore.saveSlot(slotIndex, {
        blob: slot.customBlob,
        fileName: slot.customName,
        caption: slot.caption,
      });
    }

    await Promise.all(targets.map(({ slotIndex }) => applyFacePhoto(slotIndex)));
    soundFX.playWandSparkle();
    showGestureToast(
      '🖼️',
      targets.length === 1 ? `已装裱至「${photoSlots[targets[0].slotIndex].label}」` : `已装裱 ${targets.length} 张专属照片`,
      '六面 3D 鎏金相框已更新'
    );

    // 若礼盒正处于合拢状态，自动优雅拆开方便用户立刻欣赏装裱效果
    if (cubeScene.getCurrentOpenness() < 0.55) {
      setManualOpenness(0.88);
    }
  }

  function setPhotoModalOpen(open) {
    const next = Boolean(open);
    if (next && state.immersive) setImmersive(false);
    if (next && state.guideOpen) setGuideOpen(false);
    state.photoModalOpen = next;
    els.btnPhotos?.classList.toggle('active', next);
    if (next) {
      ensurePhotoSlotsGridBuilt();
      syncFitModeButtons();
      for (let i = 0; i < photoSlots.length; i++) syncSlotCardUI(i);
    }
    els.photoModal?.classList.toggle('hidden', !next);
  }

  async function setPhotoFitMode(mode) {
    const normalized = mode === 'contain' ? 'contain' : 'cover';
    if (state.photoFitMode === normalized) return;
    state.photoFitMode = normalized;
    await photoStore.setFitMode(normalized);
    syncFitModeButtons();
    await applyAllFacePhotos();
    showGestureToast('🖼️', normalized === 'contain' ? '已切换：完整留白' : '已切换：满框裁切', '全部六面相框已实时重绘');
  }

  function normalizeFolderPhotoEntries(rawFiles) {
    if (!Array.isArray(rawFiles)) return [];
    const normalized = [];
    for (const item of rawFiles) {
      if (normalized.length >= photoSlots.length) break;
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (!trimmed) continue;
        const isDirectUrl = /^(?:\.\/|\/|https?:\/\/|data:)/i.test(trimmed);
        const encodedPath = trimmed
          .replace(/^photos[/\\]+/i, '')
          .split(/[/\\]+/)
          .filter(Boolean)
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        const url = isDirectUrl ? trimmed : `./photos/${encodedPath}`;
        normalized.push({ name: trimmed, url });
      } else if (item && typeof item === 'object') {
        if (typeof item.url === 'string' && item.url.trim()) {
          normalized.push({ name: String(item.name || ''), url: item.url.trim() });
        } else if (typeof item.name === 'string' && item.name.trim()) {
          const name = item.name.trim();
          normalized.push({ name, url: `./photos/${encodeURIComponent(name)}` });
        }
      }
    }
    return normalized;
  }

  async function fetchPreloadedFolderPhotos() {
    const tryFetchJsonList = async (endpoint) => {
      try {
        const resp = await fetch(endpoint, { cache: 'no-store' });
        if (!resp.ok) return null;
        const data = await resp.json();
        if (!data || !Array.isArray(data.files)) return null;
        return normalizeFolderPhotoEntries(data.files);
      } catch {
        return null;
      }
    };

    // 优先请求本地 server.mjs 的 /api/photos；纯静态托管（腾讯云 / GitHub Pages）下自动回退 ./photos/manifest.json
    const apiFiles = await tryFetchJsonList('./api/photos');
    if (apiFiles !== null) return apiFiles;

    const manifestFiles = await tryFetchJsonList('./photos/manifest.json');
    return manifestFiles || [];
  }

  async function initPhotoGallery() {
    await photoStore.init();
    const [storedSlots, savedFitMode, folderFiles] = await Promise.all([
      photoStore.getAllSlots(),
      photoStore.getFitMode(),
      fetchPreloadedFolderPhotos(),
    ]);

    state.photoFitMode = savedFitMode;
    const facesToApply = [];

    for (let i = 0; i < photoSlots.length; i++) {
      const slot = photoSlots[i];
      const rec = storedSlots[i];
      if (rec) {
        slot.customBlob = rec.blob instanceof Blob ? rec.blob : null;
        slot.customName = rec.fileName || '';
        slot.caption = rec.caption || '';
        refreshSlotPreviewUrl(slot);
      }
      if (folderFiles[i] && typeof folderFiles[i].url === 'string') {
        slot.folderUrl = folderFiles[i].url;
        slot.folderName = folderFiles[i].name || '';
      }
      if (slot.customBlob || slot.folderUrl || slot.caption) {
        facesToApply.push(i);
      }
    }

    syncFitModeButtons();
    updatePhotoCountBadge();
    if (facesToApply.length > 0) {
      await Promise.all(facesToApply.map((idx) => applyFacePhoto(idx)));
    }
  }

  // 照片管理按钮与弹窗事件绑定
  els.btnPhotos?.addEventListener('click', () => {
    ensureAudioUnlocked();
    setPhotoModalOpen(!state.photoModalOpen);
  });
  els.btnPhotoModalClose?.addEventListener('click', () => setPhotoModalOpen(false));
  els.photoModalBackdrop?.addEventListener('click', () => setPhotoModalOpen(false));
  els.btnPhotoImportAll?.addEventListener('click', () => {
    ensureAudioUnlocked();
    els.photoInputMulti.value = '';
    els.photoInputMulti.click();
  });
  els.btnFitCover?.addEventListener('click', () => setPhotoFitMode('cover'));
  els.btnFitContain?.addEventListener('click', () => setPhotoFitMode('contain'));
  els.btnPhotoClearAll?.addEventListener('click', () => {
    ensureAudioUnlocked();
    clearAllCustomPhotos();
  });
  els.photoInputMulti?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      importPhotoFiles(e.target.files, null);
    }
  });
  els.photoInputSingle?.addEventListener('change', (e) => {
    const idx = pendingSingleSlot;
    pendingSingleSlot = null;
    if (idx !== null && e.target.files && e.target.files.length > 0) {
      importPhotoFiles(e.target.files, idx);
    }
  });

  // 全局桌面拖拽照片直放（支持 1~6 张图片直接拖进浏览器窗口）
  const hasDragFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    dragDepth += 1;
    els.photoDropOverlay?.classList.remove('hidden');
  });
  window.addEventListener('dragover', (e) => {
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasDragFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      els.photoDropOverlay?.classList.add('hidden');
    }
  });
  window.addEventListener('drop', (e) => {
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    els.photoDropOverlay?.classList.add('hidden');
    ensureAudioUnlocked();
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      importPhotoFiles(e.dataTransfer.files, null);
    }
  });

  // 键盘快捷键：Space 开合、F 礼花、W 暴雪旋风、P 照片画廊、R 重置视角、H 沉浸模式、M 静音切换
  // 照片管理弹窗打开时自动暂停全部礼盒快捷键（仅保留 Esc 关闭弹窗，防止输入寄语误触）
  let gustToggleDir = 1;
  window.addEventListener('keydown', (e) => {
    if (state.photoModalOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPhotoModalOpen(false);
      }
      return;
    }

    const targetTag = e.target?.tagName;
    if (
      targetTag === 'INPUT' ||
      targetTag === 'TEXTAREA' ||
      targetTag === 'SELECT' ||
      targetTag === 'BUTTON' ||
      e.target?.isContentEditable
    ) {
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      ensureAudioUnlocked();
      const next = cubeScene.getCurrentOpenness() > 0.5 ? 0 : 1;
      setManualOpenness(next);
    } else if (e.key === 'f' || e.key === 'F') {
      triggerManualFirework('快捷键 F 触发');
    } else if (e.key === 'w' || e.key === 'W') {
      triggerManualSnowGust(gustToggleDir, '快捷键 W 触发');
      gustToggleDir = -gustToggleDir;
    } else if (e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      ensureAudioUnlocked();
      setPhotoModalOpen(true);
    } else if (e.key === 'r' || e.key === 'R') {
      cubeScene.resetView();
      showGestureToast('✦', '视角已回正', '重置礼盒朝向与镜头');
    } else if (e.key === 'h' || e.key === 'H') {
      setImmersive(!state.immersive);
    } else if (e.key === 'Escape') {
      if (state.immersive) setImmersive(false);
      else if (state.guideOpen) setGuideOpen(false);
    } else if (e.key === 'm' || e.key === 'M') {
      const next = !soundFX.isEnabled();
      soundFX.setEnabled(next);
      syncSoundButton();
    }
  });

  // 页面卸载时释放摄像头、音频、对象 URL 与 WebGL 资源
  window.addEventListener('beforeunload', () => {
    if (toastTimer) clearTimeout(toastTimer);
    if (gestureToastTimer) clearTimeout(gestureToastTimer);
    for (let i = 0; i < captionTimers.length; i++) {
      if (captionTimers[i]) clearTimeout(captionTimers[i]);
    }
    for (const slot of photoSlots) {
      if (slot.previewUrl) URL.revokeObjectURL(slot.previewUrl);
    }
    handTracker.stop();
    soundFX.dispose();
    cubeScene.dispose();
  });
  // 主渲染循环 + 实时 HUD 同步 + 音效联动 + FPS 统计
  let lastFrameTime = performance.now();
  let fpsFrameCount = 0;
  let fpsWindowStart = lastFrameTime;
  let lastRenderedPercent = -1;

  function renderLoop(now) {
    requestAnimationFrame(renderLoop);

    const dt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;

    cubeScene.update(dt);

    const currentOpen = cubeScene.getCurrentOpenness();
    soundFX.updateOpenness(currentOpen);

    // 同步实时开合度进度条与百分比
    const pctFloat = currentOpen * 100;
    const pctInt = Math.round(pctFloat);
    if (pctInt !== lastRenderedPercent) {
      lastRenderedPercent = pctInt;
      els.opennessPercent.textContent = `${pctInt}%`;
      els.opennessBar.setAttribute('aria-valuenow', String(pctInt));
    }
    const pctStr = `${pctFloat.toFixed(1)}%`;
    els.opennessFill.style.width = pctStr;
    els.opennessGlow.style.left = pctStr;

    // 每 450ms 更新平滑 FPS
    fpsFrameCount += 1;
    const fpsElapsed = now - fpsWindowStart;
    if (fpsElapsed >= 450) {
      const fps = Math.round((fpsFrameCount * 1000) / fpsElapsed);
      els.fpsValue.textContent = String(fps);
      fpsFrameCount = 0;
      fpsWindowStart = now;
    }
  }

  cubeScene.setHandFollowEnabled(els.toggleFollow.checked);
  syncSoundButton();
  updateCameraButton();
  syncPipVisibility();
  initPhotoGallery();
  requestAnimationFrame(renderLoop);
}
