(() => {
  const socket = io();
  socket.on("connect", () => {
    console.log("Connected to UniBid realtime channel", socket.id);
  });

  const state = {
    user: window.__INITIAL_USER__ || null,
    auctions: [],
    auctionsMeta: { page: 1, pageSize: 10, total: 0 },
    filters: { page: 1, pageSize: 10, sort: "latest" },
    selectedAuction: null,
    watchlist: [],
    myBids: { items: [], total: 0, page: 1, pageSize: 10 },
    reputation: [],
    seller: null,
    settings: null,
    dashboard: null,
    dashboardChartInstance: null,
    admin: {
      reports: [],
      audit: [],
      reveal: null,
    },
  };

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  const els = {
    notification: $("#notification"),
    signupForm: $("#signup-form"),
    loginForm: $("#login-form"),
    logoutBtn: $("#logout-btn"),
    profileInfo: $("#profile-info"),
    refreshProfileBtn: $("#refresh-profile"),
    nicknameForm: $("#nickname-form"),
    nicknameInput: $("#nickname-input"),
    studentIdForm: $("#studentid-form"),
    studentIdInput: $("#studentid-input"),
    emailForm: $("#email-form"),
    emailInput: $("#email-input"),
    realNameForm: $("#realname-form"),
    realNameInput: $("#realname-input"),
    passwordForm: $("#password-form"),
    passwordStatus: $("#password-status"),
    suggestNicknameBtn: $("#suggest-nickname"),
    settingsForm: $("#settings-form"),
    settingsStatus: $("#settings-status"),
    reloadSettingsBtn: $("#reload-settings"),
    resetSettingsBtn: $("#reset-settings"),
    createAuctionForm: $("#create-auction-form"),
    auctionFilterForm: $("#auction-filter-form"),
    refreshAuctionsBtn: $("#refresh-auctions"),
    auctionsList: $("#auctions-list"),
    auctionDetail: $("#auction-detail"),
    detailTitle: $("#detail-title"),
    detailInfo: $("#detail-info"),
    detailAttachments: $("#detail-attachments"),
    attachmentWarning: $("#attachment-warning"),
    bidForm: $("#bid-form"),
    bidHistory: $("#bid-history"),
    toggleWatchBtn: $("#toggle-watch-btn"),
    reportCurrentAuctionBtn: $("#report-current-auction"),
    watchlistContainer: $("#watchlist"),
    refreshWatchlistBtn: $("#refresh-watchlist"),
    myBidsContainer: $("#my-bids"),
    myBidsTabOngoing: $("#tab-ongoing"),
    myBidsTabEnded: $("#tab-ended"),
    refreshMyBidsBtn: $("#refresh-my-bids"),
    reputationLog: $("#reputation-log"),
    refreshReputationBtn: $("#refresh-reputation"),
    sellerSummary: $("#seller-summary"),
    dashboardChart: $("#dashboard-chart"),
    dashboardChartCanvas: $("#dashboardChartCanvas"),
    myAuctionsContainer: $("#my-auctions"),
    refreshSellerBtn: $("#refresh-seller"),
    refreshDashboardBtn: $("#refresh-dashboard"),
    walletChargeForm: $("#wallet-charge-form"),
    walletStatus: $("#wallet-status"),
    walletHistoryContainer: $("#wallet-history"),
    refreshWalletHistoryBtn: $("#refresh-wallet-history"),
    recentViewedContainer: $("#recent-viewed"),
    popularTags: $("#popular-tags"),
    reportForm: $("#report-form"),
    reportStatusMessage: $("#report-submit-message"),
    prefillReportBtn: $("#prefill-report-auction"),
    adminReportForm: $("#admin-reports-form"),
    resolveReportForm: $("#resolve-report-form"),
    revealForm: $("#reveal-form"),
    auditForm: $("#audit-form"),
    adminResults: $("#admin-results"),
    previewModal: $("#attachment-preview-modal"),
    previewBody: $("#attachment-preview-body"),
    previewTitle: $("#preview-title"),
    closePreviewBtn: $("#close-preview-btn"),
    previewBackdrop: document.querySelector("[data-close-preview]"),
    // Edit auction modal
    adminDeleteAuctionForm: $("#admin-delete-auction-form"),
    adminDeleteReportForm: $("#admin-delete-report-form"),
    adminDeleteUserForm: $("#admin-delete-user-form"),
    adminCleanupEndedForm: $("#admin-cleanup-ended-form"),
    editModal: $("#edit-auction-modal"),
    editForm: $("#edit-auction-form"),
    editStatus: $("#edit-auction-status"),
    closeEditBtn: $("#close-edit-btn"),
    editBackdrop: document.querySelector("[data-close-edit]"),
    toggleReportFormBtn: $("#toggle-report-form-btn"),
    transactionsLog: $("#transactions-log"),
    refreshTransactionsBtn: $("#refresh-transactions"),
  };

  let notificationTimeout = null;
  state.recentViewed = [];
  const renderRecentViewedList = () => {
    const container = els.recentViewedContainer;
    if (!container) return;
    const list = Array.isArray(state.recentViewed) ? state.recentViewed : [];
    if (!list.length) {
      container.classList.add("empty");
      container.innerHTML = `<p>최근 본 항목이 없습니다.</p>`;
      return;
    }
    container.classList.remove("empty");
    container.innerHTML = list
      .slice(0, 5)
      .map(
        (item) => `
        <article class="card" data-auction-id="${item.id}">
          <h3>${escapeHtml(item.title || "제목 없음")}</h3>
          <div class="auction-meta">
            <span>현재가: ${formatCurrency(item.currentPrice || 0)}</span>
            <span>마감: ${formatDateTime(item.endAt || Date.now())}</span>
          </div>
          <div class="auction-action-buttons">
            <button type="button" class="details-btn" data-auction-id="${item.id}">상세보기</button>
          </div>
        </article>
      `
      )
      .join("");
  };
  const loadRecentViewed = async () => {
    if (!els.recentViewedContainer) return;
    if (!state.user) {
      state.recentViewed = [];
      renderRecentViewedList();
      try { ensureRecentDeleteButtons(); } catch {}
      return;
    }
    try {
      const data = await jsonRequest("/user/recent-viewed");
      state.recentViewed = data.items || [];
      renderRecentViewedList();
      try { ensureRecentDeleteButtons(); } catch {}
    } catch (error) {
      state.recentViewed = [];
      renderRecentViewedList();
      try { ensureRecentDeleteButtons(); } catch {}
    }
  };
  // Ensure a small delete button appears next to the details button on
  // each recent-viewed card and wire it to deleteRecentItem(id).
  const ensureRecentDeleteButtons = () => {
    const container = els.recentViewedContainer;
    if (!container) return;
    container.querySelectorAll('article.card[data-auction-id]').forEach((card) => {
      const auctionId = card.getAttribute("data-auction-id");
      const actions = card.querySelector(".auction-action-buttons");
      if (!actions || !auctionId) return;
      let btn = card.querySelector('.recent-remove');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.type = 'button';
        btn.className = 'recent-remove';
        btn.dataset.auctionId = auctionId;
        btn.textContent = '\uC0AD\uC81C';
        actions.appendChild(btn);
      }
      if (!btn.dataset.bound) {
        btn.onclick = () => { try { if (window.deleteRecentItem) window.deleteRecentItem(auctionId); } catch {} };
        btn.dataset.bound = '1';
      }
    });
  };

  window.deleteRecentItem = async (auctionId) => {
    try { ensureAuth(); } catch { return; }
    if (!auctionId) return;
    try {
      await jsonRequest(`/user/recent-viewed/${encodeURIComponent(auctionId)}`, { method: 'DELETE' });
      if (Array.isArray(state.recentViewed)) {
        state.recentViewed = state.recentViewed.filter((it) => String(it.id) !== String(auctionId));
      }
      try { renderRecentViewedList(); } catch {}
      try { ensureRecentDeleteButtons(); } catch {}
      try { notify('\uCD5C\uADFC \uBCF8 \uD56D\uBAA9\uC744 \uC0AD\uC81C\uD588\uC5B4\uC694.'); } catch {}
    } catch (e) {
      try { notify(e.message || '\uC0AD\uC81C\uC5D0 \uC2E4\uD328\uD588\uC5B4\uC694.', 'error'); } catch {}
    }
  };
    const el = els.notification;
  const notify = (message, type = "success", duration = 4000) => {
    const el = els.notification;
    el.textContent = message;
    el.dataset.type = type;
    el.hidden = false;
    el.classList.add("show");
    if (notificationTimeout) {
      clearTimeout(notificationTimeout);
    }
    notificationTimeout = setTimeout(() => {
      el.classList.remove("show");
      el.hidden = true;
    }, duration);
  };

  const jsonRequest = async (url, { method = "GET", body, headers = {} } = {}) => {
    const config = {
      method,
      credentials: "include",
      headers: { ...headers },
    };
    if (body !== undefined) {
      config.body = JSON.stringify(body);
      config.headers["Content-Type"] = "application/json";
    }
    const response = await fetch(url, config);
    if (response.status === 204) {
      return null;
    }
    let payload = null;
    try {
      payload = await response.json();
    } catch (error) {
      payload = null;
    }
    if (!response.ok) {
      const message = payload?.message || response.statusText || "요청실패";
      const err = new Error(message);
      err.status = response.status;
      throw err;
    }
    return payload;
  };

  const showPasswordStatus = (message = "", type = "info") => {
    const el = els.passwordStatus;
    if (!el) return;
    if (!message) {
      el.textContent = "";
      el.hidden = true;
      return;
    }
    el.textContent = message;
    el.dataset.type = type;
    el.hidden = false;
  };

  const setReportStatusMessage = (message = "", type = "success") => {
    if (!els.reportStatusMessage) return;
    if (!message) {
      els.reportStatusMessage.textContent = "";
      els.reportStatusMessage.removeAttribute("data-type");
      els.reportStatusMessage.hidden = true;
      return;
    }
    els.reportStatusMessage.textContent = message;
    els.reportStatusMessage.dataset.type = type;
    els.reportStatusMessage.hidden = false;
  };

  const multipartRequest = async (url, formData, method = "POST") => {
    const response = await fetch(url, {
      method,
      credentials: "include",
      body: formData,
    });
    if (!response.ok) {
      let payload = null;
      try {
        payload = await response.json();
      } catch (error) {
        payload = null;
      }
      const message = payload?.message || response.statusText || "요청실패";
      const err = new Error(message);
      err.status = response.status;
      throw err;
    }
    return response.json();
  };

  const ensureAuth = () => {
    if (!state.user) {
      notify("로그인이 필요합니다", "error");
      throw new Error("AUTH_REQUIRED");
    }
  };

  const formatCurrency = (value) => {
    if (!Number.isFinite(Number(value))) return "-";
    return new Intl.NumberFormat("ko-KR", {
      style: "currency",
      currency: "KRW",
      maximumFractionDigits: 0,
    }).format(Number(value));
  };

  const formatFileSize = (bytes) => {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) {
      return "-";
    }
    if (value >= 1024 * 1024) {
      return `${(value / 1024 / 1024).toFixed(2)} MB`;
    }
    if (value >= 1024) {
      return `${(value / 1024).toFixed(1)} KB`;
    }
    return `${value} B`;
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const formatReputation = (value) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return 0;
    }
    return numeric;
  };

  const isPreviewableMime = (mimeType = "") =>
    typeof mimeType === "string" &&
    /^(image\/(jpe?g|png)|application\/pdf)$/i.test(mimeType);

  const formatDateTime = (value) => {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";
    return `${date.toLocaleDateString("ko-KR")} ${date
      .toLocaleTimeString("ko-KR")
      .replace(/\.\d+$/, "")}`;
  };

  // KST 고정 표기 (Asia/Seoul) + 라벨
  const formatDateTimeKST = (value) => {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";
    try {
      const f = new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
      return `${f.format(date)} (KST)`;
    } catch (_) {
      // Fallback to local formatting if Intl options are unsupported
      return `${date.toLocaleDateString('ko-KR')} ${date.toLocaleTimeString('ko-KR').replace(/\.\d+$/, '')} (KST)`;
    }
  };

  const SETTINGS_DEFAULTS = {
    theme: "light",
    language: "ko",
    timezone: "Asia/Seoul",
    accentColor: "#2563eb",
  };

  const I18N = {
    ko: {
      "hero.title": "UniBid",
      "hero.subtitle": "익명성을 보장하는 학습자료 실시간 경매 플랫폼",
      "hero.swagger": "Swagger 문서",
      "nav.home": "홈",
      "nav.account": "계정",
      "nav.about": "소개",
      "nav.auctions": "경매",
      "nav.support": "신고 · 관리자",
      "common.details": "상세보기",
      "common.delete": "삭제하기",
      "common.report": "신고하기",
      "common.ok": "확인",
      "notify.login.success": "로그인 되었습니다.",
      "notify.logout.success": "로그아웃 되었습니다.",
      "notify.charge.success": "충전되었습니다.",
      "notify.bid.success": "입찰이 완료되었습니다.",
      "notify.like.success": "추천했습니다.",
      "notify.report.submitted": "신고가 접수되었습니다.",
      "notify.auth.required": "로그인이 필요합니다.",
      "notify.preview.unavailable": "미리보기를 사용할 수 없습니다.",
      "notify.preview.open.failed": "미리보기를 열 수 없습니다.",
      "dashboard.axis.x": "지표",
      "dashboard.axis.y": "개수",
      "account.title": "사용자 계정",
      "account.signup.title": "회원가입",
      "account.signup.student": "학번",
      "account.signup.email": "이메일",
      "account.signup.realName": "실명",
      "account.signup.password": "비밀번호",
      "account.signup.submit": "회원가입",
      "account.login.title": "로그인",
      "account.login.student": "학번",
      "account.login.password": "비밀번호",
      "account.login.submit": "로그인",
      "account.profile.title": "내 정보",
      "account.profile.update": "변경",
      "account.profile.suggest": "추천",
      "account.logout": "로그아웃",
      "settings.title": "환경 설정",
      "settings.refresh": "새로고침",
      "settings.reset": "초기화",
      "settings.theme": "테마",
      "settings.theme.light": "라이트",
      "settings.theme.dark": "다크",
      "settings.theme.system": "시스템",
      "settings.language": "언어",
      "settings.language.ko": "한국어",
      "settings.language.en": "영어",
      "settings.timezone": "타임존",
      "settings.timezone.placeholder": "예: Asia/Seoul",
      "settings.accent": "버튼 색상",
      "settings.save": "저장",
      "settings.message.loaded": "환경 설정을 불러왔습니다.",
      "settings.message.saved": "환경 설정이 저장되었습니다.",
      "settings.message.reset": "환경 설정을 초기화했습니다.",
      "settings.message.error": "환경 설정 동기화 중 오류가 발생했습니다.",
      "common.refresh": "새로고침",
      "common.search": "검색",
      "common.page": "페이지",
      "common.load": "불러오기",
      "common.update": "갱신",
      "common.all": "전체",
      "auction.create.title": "경매 등록",
      "auction.create.titleLabel": "제목",
      "auction.create.description": "설명",
      "auction.create.price": "시작가 (KRW)",
      "auction.create.tags": "태그 (쉼표 구분)",
      "auction.create.start": "시작 시간",
      "auction.create.end": "종료 시간",
      "auction.create.attach": "자료 첨부 (이미지/PDF)",
      "auction.create.submit": "경매 생성",
      "auction.browser.title": "전체 경매",
      "auction.browser.status": "상태",
      "auction.browser.tag": "태그",
      "auction.browser.seller": "판매자 ID",
      "auction.browser.empty": "등록된 경매가 없습니다.",
      "auction.status.scheduled": "시작 예정",
      "auction.status.active": "진행 중",
      "auction.status.ended": "종료",
      "auction.status.cancelled": "취소",
      "auction.detail.title": "경매 상세",
      "auction.detail.watch": "관심등록",
      "auction.detail.watchDisabled": "관심등록 불가",
      "auction.detail.report": "신고하기",
      "auction.detail.status": "상태",
      "auction.detail.currentPrice": "현재가",
      "auction.detail.bidCount": "입찰 수",
      "auction.detail.countSuffix": "회",
      "auction.detail.endsAt": "마감 시각",
      "auction.detail.watchers": "관심 수",
      "auction.detail.personSuffix": "명",
      "auction.detail.bid": "입찰 금액 (KRW)",
      "auction.detail.ownerCannotBid": "자신이 등록한 경매에는 입찰할 수 없습니다.",
      "auction.detail.ownerCannotWatch": "자신의 경매는 관심등록할 수 없습니다.",
      "auction.detail.ownerCannotReport": "자신의 경매는 신고할 수 없습니다.",
      "auction.detail.submit": "입찰하기",
      "auction.detail.selectFirst": "경매 상세를 먼저 선택하세요.",
      "auction.detail.seller": "판매자",
      "auction.detail.sellerId": "ID",
      "bids.mine.title": "내 입찰 목록",
      "watchlist.title": "관심 경매",
      "watchlist.empty": "관심 목록이 비어있습니다.",
      "myAuctions.empty": "등록한 경매가 없습니다.",
      "myAuctions.title": "내가 등록한 경매",
      "myAuctions.view": "상세보기",
      "myAuctions.delete": "경매 취소",
      "myAuctions.deleteDisabled": "취소 불가",
      "dashboard.activity": "활동 요약",
      "dashboard.activity.empty": "데이터를 불러오는 중입니다.",
      "dashboard.activity.updated": "활동 요약을 갱신했습니다.",
      "dashboard.metric.bids": "입찰 횟수",
      "dashboard.metric.listings": "등록한 경매",
      "dashboard.metric.watch": "관심 매물",
      "seller.title": "판매자 대시보드",
      "seller.empty": "판매자 정보가 없습니다.",
      "seller.summary.total": "전체 경매",
      "seller.summary.revenue": "총 매출 (종료 경매)",
      "seller.summary.reputation": "평판",
      "seller.recent": "최근 경매",
      "seller.purchases": "최근 낙찰한 경매",
      "seller.purchases.empty": "낙찰한 경매가 없습니다.",
      "reputation.title": "평판 기록",
      "reputation.empty": "데이터가 없습니다.",
      "preview.overlay.message": "전체 자료는 입찰 완료 후 확인할 수 있습니다.",
      "preview.placeholder": "미리볼 파일을 선택하세요.",
      "preview.loading": "미리보기를 불러오는 중입니다...",
      "preview.unsupported": "미리보기를 지원하지 않는 파일 형식입니다.",
      "report.title": "신고 및 감사 요청",
      "admin.reports.list": "신고 목록",
      "admin.reports.resolve": "신고 처리",
      "admin.reports.reveal": "신원 확인",
      "admin.reports.revealButton": "신원 조회",
      "admin.audit.title": "감사 로그",
        "report.category.USER_CONDUCT": "사용자 행위",
        "report.category.CONTENT": "콘텐츠",
        "report.category.FRAUD": "사기",
        "report.category.OTHER": "기타",
        "report.status.PENDING": "대기",
        "report.status.RESOLVED": "해결됨",
        "report.status.DISMISSED": "기각됨",
      },
      en: {
      "hero.title": "UniBid",
      "hero.subtitle": "Realtime auction platform for study materials with anonymity.",
      "hero.swagger": "Swagger Docs",
      "nav.home": "Home",
      "nav.account": "Account",
      "nav.about": "About",
      "nav.auctions": "Auctions",
      "nav.support": "Support & Admin",
      "common.details": "Details",
      "common.delete": "Delete",
      "common.report": "Report",
      "common.ok": "OK",
      "notify.login.success": "Logged in.",
      "notify.logout.success": "Logged out.",
      "notify.charge.success": "Charged successfully.",
      "notify.bid.success": "Bid placed.",
      "notify.like.success": "Liked.",
      "notify.report.submitted": "Report submitted.",
      "notify.auth.required": "Login required.",
      "notify.preview.unavailable": "Preview is unavailable.",
      "notify.preview.open.failed": "Failed to open preview.",
      "dashboard.axis.x": "Metric",
      "dashboard.axis.y": "Count",
      "account.title": "User Account",
      "account.signup.title": "Sign Up",
      "account.signup.student": "Student ID",
      "account.signup.email": "Email",
      "account.signup.realName": "Real Name",
      "account.signup.password": "Password",
      "account.signup.submit": "Sign Up",
      "account.login.title": "Log In",
      "account.login.student": "Student ID",
      "account.login.password": "Password",
      "account.login.submit": "Log In",
      "account.profile.title": "My Profile",
      "account.profile.update": "Update",
      "account.profile.suggest": "Suggest",
      "account.logout": "Log Out",
      "settings.title": "Preferences",
      "settings.refresh": "Reload",
      "settings.reset": "Reset",
      "settings.theme": "Theme",
      "settings.theme.light": "Light",
      "settings.theme.dark": "Dark",
      "settings.theme.system": "System",
      "settings.language": "Language",
      "settings.language.ko": "Korean",
      "settings.language.en": "English",
      "settings.timezone": "Time Zone",
      "settings.timezone.placeholder": "e.g. Asia/Seoul",
      "settings.accent": "Button Color",
      "settings.save": "Save",
      "settings.message.loaded": "Settings loaded.",
      "settings.message.saved": "Settings have been saved.",
      "settings.message.reset": "Settings reset to default.",
      "settings.message.error": "Failed to sync settings.",
      "common.refresh": "Refresh",
      "common.search": "Search",
      "common.page": "Page",
      "common.load": "Load",
      "common.update": "Update",
      "common.all": "All",
      "auction.create.title": "Create Auction",
      "auction.create.titleLabel": "Title",
      "auction.create.description": "Description",
      "auction.create.price": "Starting Price (KRW)",
      "auction.create.tags": "Tags (comma separated)",
      "auction.create.start": "Start Time",
      "auction.create.end": "End Time",
      "auction.create.attach": "Attachments (Image/PDF)",
      "auction.create.submit": "Create Auction",
      "auction.browser.title": "All Auctions",
      "auction.browser.status": "Status",
      "auction.browser.tag": "Tag",
      "auction.browser.seller": "Seller ID",
      "auction.browser.empty": "No auctions available.",
      "auction.status.scheduled": "Scheduled",
      "auction.status.active": "Active",
      "auction.status.ended": "Ended",
      "auction.status.cancelled": "Cancelled",
      "auction.detail.title": "Auction Detail",
      "auction.detail.watch": "Watch",
      "auction.detail.watchDisabled": "Watch Disabled",
      "auction.detail.report": "Report",
      "auction.detail.status": "Status",
      "auction.detail.currentPrice": "Current Price",
      "auction.detail.bidCount": "Bid Count",
      "auction.detail.countSuffix": "bids",
      "auction.detail.endsAt": "Ends At",
      "auction.detail.watchers": "Watchers",
      "auction.detail.personSuffix": "users",
      "auction.detail.bid": "Bid Amount (KRW)",
      "auction.detail.ownerCannotBid": "You cannot bid on your own auction.",
      "auction.detail.ownerCannotWatch": "You cannot watch your own auction.",
      "auction.detail.ownerCannotReport": "You cannot report your own auction.",
      "auction.detail.submit": "Place Bid",
      "auction.detail.selectFirst": "Select an auction first.",
      "auction.detail.seller": "Seller",
      "auction.detail.sellerId": "ID",
      "bids.mine.title": "My Bid Activity",
      "watchlist.title": "Watchlist",
      "watchlist.empty": "Your watchlist is empty.",
      "myAuctions.empty": "No auctions registered.",
      "myAuctions.title": "My Listings",
      "myAuctions.view": "View details",
      "myAuctions.delete": "Cancel auction",
      "myAuctions.deleteDisabled": "Cannot cancel",
      "dashboard.activity": "Activity Overview",
      "dashboard.activity.empty": "Loading statistics...",
      "dashboard.activity.updated": "Activity overview refreshed.",
      "dashboard.metric.bids": "Bids",
      "dashboard.metric.listings": "Listings",
      "dashboard.metric.watch": "Watchlist",
      "seller.title": "Seller Dashboard",
      "seller.empty": "No seller information.",
      "seller.summary.total": "Total Auctions",
      "seller.summary.revenue": "Revenue (ended)",
      "seller.summary.reputation": "Reputation",
      "seller.recent": "Recent Listings",
      "seller.purchases": "Recent Purchases",
      "seller.purchases.empty": "No winning auctions yet.",
      "reputation.title": "Reputation History",
      "reputation.empty": "No reputation data.",
      "preview.overlay.message": "Full content unlocks after a successful bid.",
      "preview.placeholder": "Choose a file to preview.",
      "preview.loading": "Loading preview...",
      "preview.unsupported": "Preview is not available for this file type.",
      "report.title": "Reports & Audits",
      "admin.reports.list": "Report List",
      "admin.reports.resolve": "Resolve Report",
      "admin.reports.reveal": "Reveal Identity",
      "admin.reports.revealButton": "Reveal",
        "admin.audit.title": "Audit Logs",
        "report.category.USER_CONDUCT": "User conduct",
        "report.category.CONTENT": "Content",
        "report.category.FRAUD": "Fraud",
        "report.category.OTHER": "Other",
        "report.status.PENDING": "Pending",
        "report.status.RESOLVED": "Resolved",
        "report.status.DISMISSED": "Dismissed",
      },
    };

    const getActiveLanguage = () => {
      // Language switching disabled: always use Korean
      return "ko";
    };

  const t = (key, fallback = "") => {
    const lang = getActiveLanguage();
    const dict = I18N[lang] || I18N.ko;
    return dict[key] || fallback;
  };

    const formatReportCategory = (value) => {
      // Prefer i18n dictionary when available
      try {
        const key = String(value || "OTHER").toUpperCase();
        const translated = t(`report.category.${key}`, "");
        if (translated) return translated;
      } catch (_) {}
      const map = {
      USER_CONDUCT: "사용자 행위 위반",
      CONTENT: "콘텐츠 문제",
      FRAUD: "사기 · 거래 위반",
      OTHER: "기타",
    };
    return map[value] || value || "-";
  };

    const formatReportStatus = (value) => {
      // Prefer i18n dictionary when available
      try {
        const key = String(value || "PENDING").toUpperCase();
        const translated = t(`report.status.${key}`, "");
        if (translated) return translated;
      } catch (_) {}
      const map = {
      PENDING: "대기",
      RESOLVED: "처리 완료",
      DISMISSED: "기각",
    };
    return map[value] || value || "-";
  };

  const normaliseAuctionId = (value) =>
    value === undefined || value === null ? "" : String(value);

  const applyPatchToAuctionList = (items, auctionId, patch) => {
    if (!Array.isArray(items)) {
      return false;
    }
    let updated = false;
    for (let index = 0; index < items.length; index += 1) {
      const candidate = items[index];
      const candidateId = normaliseAuctionId(candidate?.id ?? candidate?._id);
      if (candidateId !== auctionId) {
        continue;
      }
      items[index] = { ...candidate, ...patch };
      updated = true;
    }
    return updated;
  };

  const patchAuctionCollections = (auctionId, patch) => {
    const result = { auctions: false, watchlist: false };
    if (state.auctions && Array.isArray(state.auctions.items)) {
      result.auctions =
        applyPatchToAuctionList(state.auctions.items, auctionId, patch) ||
        result.auctions;
    } else if (Array.isArray(state.auctions)) {
      result.auctions =
        applyPatchToAuctionList(state.auctions, auctionId, patch) || result.auctions;
    }
    result.watchlist =
      applyPatchToAuctionList(state.watchlist, auctionId, patch) ||
      result.watchlist;
    return result;
  };

  // Remove an auction by id from in-memory collections and return what changed
  const removeFromAuctionCollections = (auctionId) => {
    const id = normaliseAuctionId(auctionId);
    const removed = { auctions: false, watchlist: false, myBids: false };
    if (state.auctions && Array.isArray(state.auctions.items)) {
      const before = state.auctions.items.length;
      state.auctions.items = state.auctions.items.filter((a) => normaliseAuctionId(a?.id ?? a?._id) !== id);
      removed.auctions = state.auctions.items.length !== before;
    } else if (Array.isArray(state.auctions)) {
      const before = state.auctions.length;
      state.auctions = state.auctions.filter((a) => normaliseAuctionId(a?.id ?? a?._id) !== id);
      removed.auctions = state.auctions.length !== before;
    }
    if (Array.isArray(state.watchlist)) {
      const before = state.watchlist.length;
      state.watchlist = state.watchlist.filter((a) => normaliseAuctionId(a?.id ?? a?._id) !== id);
      removed.watchlist = state.watchlist.length !== before;
    }
    if (state.myBids && Array.isArray(state.myBids.items)) {
      const before = state.myBids.items.length;
      state.myBids.items = state.myBids.items.filter((b) => normaliseAuctionId(b?.auctionId) !== id);
      removed.myBids = state.myBids.items.length !== before;
    }
    return removed;
  };

  const prependBid = (bids = [], bid, limit = 10) => {
    if (!bid) {
      return bids;
    }
    const next = [bid, ...(Array.isArray(bids) ? bids : [])];
    if (next.length > limit) {
      next.length = limit;
    }
    return next;
  };

  const toggleAuthUI = (isAuthenticated) => {
    const disableGroup = (el, disabled) => {
      if (!el) return;
      el.querySelectorAll("input, textarea, button, select").forEach((child) => {
        if (child.dataset.ignoreAuth === "true") return;
        child.disabled = disabled;
      });
    };

    disableGroup(els.createAuctionForm, !isAuthenticated);
    disableGroup(els.nicknameForm, !isAuthenticated);
    if (els.logoutBtn) {
      els.logoutBtn.disabled = !isAuthenticated;
    }
    if (els.suggestNicknameBtn) {
      els.suggestNicknameBtn.disabled = !isAuthenticated;
    }
    if (els.refreshWatchlistBtn) {
      els.refreshWatchlistBtn.disabled = !isAuthenticated;
    }
    if (els.refreshMyBidsBtn) {
      els.refreshMyBidsBtn.disabled = !isAuthenticated;
    }
    if (els.refreshReputationBtn) {
      els.refreshReputationBtn.disabled = !isAuthenticated;
    }
    if (els.refreshSellerBtn) {
      els.refreshSellerBtn.disabled = !isAuthenticated;
    }
    if (els.refreshDashboardBtn) {
      els.refreshDashboardBtn.disabled = !isAuthenticated;
    }
    if (els.reportForm) {
      disableGroup(els.reportForm, !isAuthenticated);
    }
    if (els.reportCurrentAuctionBtn) {
      els.reportCurrentAuctionBtn.disabled = !isAuthenticated;
    }
    if (els.prefillReportBtn) {
      els.prefillReportBtn.disabled = !isAuthenticated;
    }
    if (els.settingsForm) {
      disableGroup(els.settingsForm, !isAuthenticated);
    }
    if (els.reloadSettingsBtn) {
      els.reloadSettingsBtn.disabled = !isAuthenticated;
    }
    if (els.resetSettingsBtn) {
      els.resetSettingsBtn.disabled = !isAuthenticated;
    }
    if (els.settingsStatus && !isAuthenticated) {
      els.settingsStatus.hidden = true;
    }
  };

  let currentPreviewUrl = null;

  const openPreviewModal = (title) => {
    if (!els.previewModal) {
      return;
    }
    if (currentPreviewUrl) {
      URL.revokeObjectURL(currentPreviewUrl);
      currentPreviewUrl = null;
    }
    if (els.previewTitle) {
      els.previewTitle.textContent = title || "첨부 미리보기";
    }
    els.previewModal.hidden = false;
    document.body.classList.add("modal-open");
  };

  const setPreviewContent = (html) => {
    if (!els.previewBody) {
      return;
    }
    els.previewBody.innerHTML = html;
  };

  const resetPreviewContent = () => {
    setPreviewContent(
      `<p class="preview-status">${t("preview.placeholder", "미리볼 파일을 선택하세요.")}</p>`
    );
  };

  const closeAttachmentPreview = () => {
    if (!els.previewModal) {
      return;
    }
    els.previewModal.hidden = true;
    document.body.classList.remove("modal-open");
    resetPreviewContent();
    if (currentPreviewUrl) {
      URL.revokeObjectURL(currentPreviewUrl);
      currentPreviewUrl = null;
    }
  };

  const openAttachmentPreviewFromBlob = (blob, { mimeType, originalName }) => {
    if (!els.previewBody) {
      return;
    }
    if (currentPreviewUrl) {
      URL.revokeObjectURL(currentPreviewUrl);
      currentPreviewUrl = null;
    }
    const blobUrl = URL.createObjectURL(blob);
    currentPreviewUrl = blobUrl;
    const safeName = escapeHtml(originalName || "泥⑤? 誘몃━蹂닿린");
    const overlayMessage = t(
      "preview.overlay.message",
      "전체 자료는 입찰 완료 후 확인할 수 있습니다."
    );
    let content = `<p class="preview-status">${t(
      "preview.unsupported",
      "미리보기를 지원하지 않는 파일 형식입니다."
    )}</p>`;
    if (/^image\//i.test(mimeType)) {
      content = `
        <div class="preview-content">
          <img src="${blobUrl}" alt="${safeName}" />
          <div class="preview-overlay"><p>${overlayMessage}</p></div>
        </div>`;
    } else if (/^application\/pdf$/i.test(mimeType)) {
      content = `
        <div class="preview-content">
          <iframe src="${blobUrl}#page=1&view=FitH" title="${safeName}"></iframe>
          <div class="preview-overlay"><p>${overlayMessage}</p></div>
        </div>`;
    }
    setPreviewContent(content);
  };

  const renderProfile = () => {
    if (!els.profileInfo) return;
    if (!state.user) {
      els.profileInfo.innerHTML = `
        <dt>상태</dt>
        <dd>로그인 필요</dd>
      `;
      toggleAuthUI(false);
      return;
    }

    toggleAuthUI(true);
    if (els.nicknameInput) {
      els.nicknameInput.value = state.user.nickname || "";
    }
    const recent =
      state.user.recentReputationEvents?.map(
        (event) =>
          `<li>${formatDateTime(event.created_at)} - ${event.reason} (${event.delta > 0 ? "+" : ""}${event.delta}) →${event.resulting_score}</li>`
      ) ?? [];

    const balanceLine = `<dt>잔액</dt><dd>${formatCurrency(state.user.balance || 0)}</dd>`;
    els.profileInfo.innerHTML = `
      <dt>익명 닉네임</dt>
      <dd>${state.user.nickname} (평판 ${formatReputation(state.user.reputation)})</dd>
      ${balanceLine}
      <dt>관리자 여부</dt>
      <dd>${state.user.isAdmin ? "✔️ 관리자" : "일반 사용자"}</dd>
      <dt>최근 평판 이벤트</dt>
      <dd>
        ${
          recent.length > 0
            ? `<ul class="simple-list">${recent.join("")}</ul>`
            : "기록 없음"
        }
      </dd>
    `;
  };

const renderSettings = () => {
  if (!els.settingsForm) return;
  const form = els.settingsForm;
  if (!state.user || !state.settings) {
    form.reset();
    applyTheme(SETTINGS_DEFAULTS.theme, SETTINGS_DEFAULTS.accentColor);
    applyLanguage(SETTINGS_DEFAULTS.language);
    if (els.settingsStatus) {
      els.settingsStatus.hidden = true;
    }
    return;
  }
  const data = {
    ...SETTINGS_DEFAULTS,
    ...state.settings,
  };

    const themeSelect = form.querySelector('select[name="theme"]');
    const languageSelect = form.querySelector('select[name="language"]');
    const timezoneInput = form.querySelector('input[name="timezone"]');
    const accentColorInput = form.querySelector('input[name="accentColor"]');

    if (themeSelect) themeSelect.value = data.theme || SETTINGS_DEFAULTS.theme;
    if (languageSelect) languageSelect.value = data.language || SETTINGS_DEFAULTS.language;
    if (timezoneInput) timezoneInput.value = data.timezone || SETTINGS_DEFAULTS.timezone;
    if (accentColorInput) accentColorInput.value = data.accentColor || SETTINGS_DEFAULTS.accentColor;

  applyTheme(data.theme, data.accentColor);
  applyLanguage(data.language);
  if (els.settingsStatus) {
    els.settingsStatus.hidden = true;
  }
};

const showSettingsStatus = (messageKey, type = "info") => {
  if (!els.settingsStatus) return;
  if (!messageKey) {
    els.settingsStatus.hidden = true;
    return;
  }
  els.settingsStatus.textContent = t(messageKey, messageKey);
  els.settingsStatus.dataset.type = type;
  els.settingsStatus.hidden = false;
};

  const loadSettings = async (showToast = false) => {
    if (!state.user) {
      state.settings = null;
      if (els.settingsForm) {
        renderSettings();
        showSettingsStatus("", "info");
      }
      applyTheme(SETTINGS_DEFAULTS.theme, SETTINGS_DEFAULTS.accentColor);
      applyLanguage(SETTINGS_DEFAULTS.language);
      return;
    }
    try {
      const settings = await jsonRequest("/user/settings");
      state.settings = settings;
      if (els.settingsForm) {
        renderSettings();
        if (showToast) {
          showSettingsStatus("settings.message.loaded", "success");
        } else {
          showSettingsStatus("", "info");
        }
      }
      applyTheme(settings.theme, settings.accentColor);
      applyLanguage(settings.language);
    } catch (error) {
      state.settings = null;
      if (els.settingsForm) {
        renderSettings();
        showSettingsStatus("settings.message.error", "error");
      }
      applyTheme(SETTINGS_DEFAULTS.theme, SETTINGS_DEFAULTS.accentColor);
      applyLanguage(SETTINGS_DEFAULTS.language);
    }
  };

  const submitSettings = async (event) => {
    event.preventDefault();
    ensureAuth();
    if (!els.settingsForm) return;
    const form = els.settingsForm;
      const payload = {
        theme: form.elements.theme.value,
        language: form.elements.language ? form.elements.language.value : SETTINGS_DEFAULTS.language,
        timezone: form.elements.timezone ? (form.elements.timezone.value.trim() || SETTINGS_DEFAULTS.timezone) : SETTINGS_DEFAULTS.timezone,
        accentColor: form.elements.accentColor.value || SETTINGS_DEFAULTS.accentColor,
      };
    try {
      const settings = await jsonRequest("/user/settings", {
        method: state.settings ? "PUT" : "POST",
        body: payload,
      });
      state.settings = settings;
      renderSettings();
      showSettingsStatus("settings.message.saved", "success");
      applyTheme(settings.theme, settings.accentColor);
      applyLanguage(settings.language);
    } catch (error) {
      showSettingsStatus("settings.message.error", "error");
    }
  };

  const resetSettings = async () => {
    try {
      ensureAuth();
    } catch (error) {
      return;
    }
    try {
      const settings = await jsonRequest("/user/settings", { method: "DELETE" });
      state.settings = settings;
      renderSettings();
      showSettingsStatus("settings.message.reset", "success");
      applyTheme(settings.theme, settings.accentColor);
      applyLanguage(settings.language);
    } catch (error) {
      showSettingsStatus("settings.message.error", "error");
    }
  };

  const reloadSettings = async () => {
    await loadSettings(true);
  };

  const setAccentColor = (color) => {
    const root = document.body; // override theme vars even in dark mode
    let normalized = (color || SETTINGS_DEFAULTS.accentColor).trim();
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(normalized)) {
      normalized = SETTINGS_DEFAULTS.accentColor;
    }
    root.style.setProperty("--color-primary", normalized);
    root.style.setProperty("--color-primary-dark", deriveDarker(normalized));
  };

  const deriveDarker = (hex) => {
    let value = hex.replace("#", "").trim();
    if (value.length === 3) {
      value = value
        .split("")
        .map((char) => char + char)
        .join("");
    }
    const num = parseInt(value, 16);
    if (Number.isNaN(num)) {
      return hex;
    }
    const r = Math.max(0, Math.floor(((num >> 16) & 255) * 0.85));
    const g = Math.max(0, Math.floor(((num >> 8) & 255) * 0.85));
    const b = Math.max(0, Math.floor((num & 255) * 0.85));
    const darker = (1 << 24) + (r << 16) + (g << 8) + b;
    return `#${darker.toString(16).slice(1)}`;
  };

    const applyTheme = (themeValue, accentColor) => {
      const theme = themeValue || SETTINGS_DEFAULTS.theme;
      const body = document.body;
      body.classList.remove("theme-light", "theme-dark");
      const resolveTheme = (value) => {
        if (value === "system") {
          return window.matchMedia("(prefers-color-scheme: dark)").matches
            ? "dark"
            : "light";
        }
        return value;
      };
      const resolved = resolveTheme(theme);
      body.classList.add(`theme-${resolved}`);
      setAccentColor(accentColor || SETTINGS_DEFAULTS.accentColor);
      // Re-render dashboard chart to apply theme-aware axis/tick colors
      try {
        if (typeof renderDashboardChart === "function") {
          renderDashboardChart();
        }
      } catch (_) {}
    };

    const applyLanguage = (languageValue) => {
      // Language switching disabled: force Korean regardless of input
      const lang = "ko";
      document.documentElement.setAttribute("lang", lang);
      const dictionary = I18N[lang] || I18N.ko;
      document.querySelectorAll("[data-i18n]").forEach((el) => {
        const key = el.dataset.i18n;
        if (!key) return;
        const text = dictionary[key];
        if (typeof text === "string") {
          el.textContent = text;
        }
      });
      if (els.settingsForm && els.settingsForm.elements.timezone) {
        const tzPlaceholder =
          dictionary["settings.timezone.placeholder"] || I18N.en["settings.timezone.placeholder"];
        els.settingsForm.elements.timezone.placeholder = tzPlaceholder;
      }
      // Re-render dynamic views so programmatic strings switch language
        try {
          if (typeof renderProfile === "function") renderProfile();
          if (typeof renderWatchlist === "function") renderWatchlist();
          if (typeof renderMyBids === "function") renderMyBids();
          if (typeof renderReputation === "function") renderReputation();
          if (typeof renderSeller === "function") renderSeller();
          if (typeof renderDashboardChart === "function") renderDashboardChart();
          // Avoid calling renderSettings here to prevent applyLanguage <-> renderSettings loop
          if (typeof renderAuctionDetail === "function") renderAuctionDetail();
        } catch (_) {}
    };

  const loadProfile = async (showToast = false) => {
    try {
      const profile = await jsonRequest("/user/profile");
      state.user = profile;
      renderProfile();
      if (showToast) {
        notify("프로필을 불러왔습니다.");
      }
      const followUpTasks = [];
      if (els.watchlistContainer || els.toggleWatchBtn) {
        followUpTasks.push(loadWatchlist());
      }
      if (els.myBidsContainer) {
        followUpTasks.push(loadMyBids("ONGOING"));
      }
      if (els.reputationLog) {
        followUpTasks.push(loadReputation());
      }
      if (els.sellerSummary || els.myAuctionsContainer) {
        followUpTasks.push(loadSellerDashboard());
      }
      if (els.recentViewedContainer) {
        followUpTasks.push(loadRecentViewed());
      }
      followUpTasks.push(loadDashboardStats(showToast));
      followUpTasks.push(loadSettings(showToast));
      await Promise.all(followUpTasks);
    } catch (error) {
      if (error.status === 401) {
        state.user = null;
        renderProfile();
        state.settings = null;
        renderSettings();
        state.watchlist = [];
        renderWatchlist();
        state.myBids = { items: [], total: 0, page: 1, pageSize: 10 };
        renderMyBids();
        state.seller = null;
        renderSeller();
        state.dashboard = null;
        renderDashboardChart();
        applyTheme(SETTINGS_DEFAULTS.theme, SETTINGS_DEFAULTS.accentColor);
        applyLanguage(SETTINGS_DEFAULTS.language);
        return;
      }
      notify(error.message, "error");
    }
  };

  const renderAuctions = () => {
    if (!els.auctionsList) return;
    const auctionsData = state.auctions || {};
    const items = Array.isArray(auctionsData)
      ? auctionsData
      : Array.isArray(auctionsData.items)
      ? auctionsData.items
      : [];
  if (!items.length) {
    els.auctionsList.classList.add("empty");
    els.auctionsList.innerHTML = `<p>${t("auction.browser.empty", "등록된 경매가 없습니다.")}</p>`;
    return;
  }
    els.auctionsList.classList.remove("empty");
    els.auctionsList.innerHTML = items
      .map((auction) => {
        const auctionId = (auction.id ?? auction._id ?? "").toString();
        const currentPrice =
          auction.currentPrice ?? auction.current_price ?? auction.latestBid ?? auction.startingPrice;
        const status = auction.status ?? auction.auctionStatus ?? "-";
        const sellerInfo = auction.sellerNickname
          ? `<span>판매자 ${auction.sellerNickname} (평판 ${formatReputation(
              auction.sellerReputation
            )})</span>`
          : "";
        const sellerUserId =
          auction.sellerUserId ?? auction.seller_user_id ?? auction.seller?.id ?? null;
        const isOwner =
          state.user && sellerUserId !== null
            ? Number(state.user.id) === Number(sellerUserId)
            : false;
        const isWatching = auctionId
          ? state.watchlist.some(
              (item) => (item && (item.id ?? item._id) ? String(item.id ?? item._id) : "") === auctionId
            )
          : false;
        const bidCount =
          auction.bidCount ?? auction.bid_count ?? auction.totalBids ?? auction.bids ?? undefined;
        const endAt = auction.endAt ?? auction.end_at ?? auction.endsAt;
        const tags = Array.isArray(auction.tags) ? auction.tags : [];
        const tagsMarkup =
          tags.length > 0
            ? `<div class="auction-tags">${tags
                .slice(0, 6)
                .map((t) => `<span class=\"tag\">#${escapeHtml(t)}</span>`)
                .join(" ")}</div>`
            : "";
        const recCount = (typeof auction.recommendationsCount === 'number')
          ? auction.recommendationsCount
          : (typeof auction.likeCount === 'number' ? auction.likeCount : 0);
        const recommendLine = `<span>추천: ${recCount}</span>`
        const description = auction.description ?? "";

        const hasReco = recCount > 0;
        const recoBadge = hasReco ? `<span class="badge">추천</span>` : "";
        return `
          <article class="card auction-card" data-auction-id="${auctionId}">
            <h3>${auction.title ?? "제목 없음"} ${recoBadge}</h3>
            <div class="auction-meta">
              <span>상태: ${status}</span>
              <span>현재가: ${formatCurrency(currentPrice)}</span>
              ${sellerInfo}
              ${bidCount !== undefined ? `<span>입찰 수: ${bidCount}</span>` : ""}
              ${recommendLine}
              ${endAt ? `<span>마감: ${formatDateTime(endAt)}</span>` : ""}
              ${tagsMarkup}
            </div>
            ${description ? `<p>${description}</p>` : ""}
            ${
              auctionId
                ? `<div class="auction-action-buttons">
                    <button type="button" class="details-btn" data-auction-id="${auctionId}">상세보기</button>
                    ${
                      isOwner
                        ? `<button type="button" class="watch-btn" data-auction-id="${auctionId}" disabled data-ignore-auth="true">내 경매</button>`
                        : `<button type="button" class="watch-btn" data-auction-id="${auctionId}">
                            ${isWatching ? "관심 해제" : "관심등록"}
                          </button>`
                    }
                  </div>`
                : ""
            }
          </article>
        `;
      })
      .join("");
  };

  const loadAuctions = async (overrideFilters) => {
    const filters = { ...state.filters, ...(overrideFilters || {}) };
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") return;
      params.append(key, value);
    });
    try {
      const search = params.toString();
      const endpoint = search ? `/auction/all?${search}` : "/auction/all";
      const data = await jsonRequest(endpoint);
      const items = Array.isArray(data)
        ? data
        : Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.data)
        ? data.data
        : [];
      state.filters = filters;
      state.auctions = {
        items,
        total: typeof data?.total === "number" ? data.total : items.length,
        page: typeof data?.page === "number" ? data.page : filters.page,
        pageSize: typeof data?.pageSize === "number" ? data.pageSize : filters.pageSize,
      };
      renderAuctions();
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const renderAuctionDetail = () => {
    if (!els.auctionDetail) return;
    const auction = state.selectedAuction;
    closeAttachmentPreview();
    if (!auction) {
      els.auctionDetail.hidden = true;
      return;
    }
    els.auctionDetail.hidden = false;
    const now = Date.now();
    const endTime = auction.endAt ? new Date(auction.endAt).getTime() : null;
    const isEnded = auction.status === "ended" || Boolean(endTime && endTime <= now);
    const isOwner = state.user && Number(state.user.id) === Number(auction.sellerUserId);
    const statusLabel = t("auction.detail.status", "상태");
    const sellerLabel = t("auction.detail.seller", "판매자");
    const sellerIdLabel = t("auction.detail.sellerId", "ID");
    const bidLabel = t("auction.detail.bid", "입찰 금액 (KRW)");
    els.detailTitle.textContent = auction.title;
    els.detailInfo.innerHTML = `
      <dt>${statusLabel}</dt><dd>${auction.status}</dd>
      <dt>${sellerLabel}</dt><dd>${auction.sellerNickname} (${sellerIdLabel}: ${auction.sellerUserId}, ${
      t("seller.summary.reputation", "평판")
    } ${formatReputation(auction.sellerReputation)})</dd>
      <dt>${t("auction.detail.currentPrice", "현재가")}</dt><dd>${formatCurrency(
        auction.currentPrice
      )}</dd>
      <dt>${t("auction.detail.bidCount", "입찰 수")}</dt><dd>${auction.bidCount} ${t(
      "auction.detail.countSuffix",
      "회"
    )}</dd>
      <dt>${t("auction.detail.startsAt", "시작 시간")}</dt><dd>${formatDateTime(auction.startAt)}</dd>
      <dt>${t("auction.detail.endsAt", "마감 시간")}</dt><dd>${formatDateTime(auction.endAt)}</dd>
      <dt>${t("auction.detail.watchers", "관심 수")}</dt><dd>${auction.watchersCount ?? 0} ${t(
      "auction.detail.personSuffix",
      "명"
    )}</dd>
      <dt>추천수</dt><dd>${
        typeof auction.recommendationsCount === 'number'
          ? auction.recommendationsCount
          : (typeof auction.likeCount === 'number' ? auction.likeCount : 0)
      }</dd>
      ${
        auction.winnerNickname
          ? `<dt>최고 입찰자</dt><dd>${auction.winnerNickname} (평판 ${formatReputation(
              auction.winnerReputation
            )})</dd>`
          : ""
      }
      <dt>태그</dt><dd>${(auction.tags || []).map((tag) => `#${tag}`).join(" ") || "없음"}</dd>
    `;

    // Recommend toggle hidden in detail view
    const showRecommend = false;
    const container = els.detailInfo.parentElement;
    if (container) {
      let btn = container.querySelector('#recommend-toggle-btn');
      if (showRecommend) {
        if (!btn) {
          btn = document.createElement('button');
          btn.id = 'recommend-toggle-btn';
          btn.type = 'button';
          btn.textContent = '추천하기';
          btn.style.marginTop = '0.5rem';
          container.appendChild(btn);
          btn.addEventListener('click', async () => {
            try { ensureAuth(); } catch { return; }
            const currentlyOn = btn.dataset.state === 'on';
            const next = !currentlyOn;
            try {
              const res = await jsonRequest(`/auction/${auction.id}/recommend`, {
                method: 'PUT',
                body: { recommended: next },
              });
              notify(next ? '추천했습니다.' : '추천을 취소했습니다.');
              // We don't have per-user state; track local toggle and reload lists
              btn.dataset.state = next ? 'on' : 'off';
              btn.textContent = next ? '추천 취소' : '추천하기';
              await loadAuctions();
            } catch (e) {
              notify(e.message || '추천 상태를 변경할 수 없습니다.', 'error');
            }
          });
        }
      } else if (btn) {
        btn.remove();
      }
    }

    if (els.detailAttachments) {
      const attachments = Array.isArray(auction.attachments) ? auction.attachments : [];
      if (attachments.length === 0) {
        els.detailAttachments.innerHTML = `<li>첨부 자료 없음</li>`;
        if (els.attachmentWarning) {
          els.attachmentWarning.hidden = true;
        }
      } else {
        const disableDownloads = !auction.canDownloadAttachments; // allow preview regardless; keep download disabled if not allowed
        if (els.attachmentWarning) {
          els.attachmentWarning.textContent =  "입찰 후에만 파일을 다운로드할 수 있습니다.";
          els.attachmentWarning.hidden = !disableDownloads;
        }
        els.detailAttachments.innerHTML = attachments
          .map((attachment) => {
            const downloadUrl = `/auction/${auction.id}/attachments/${attachment.id}`;
            const previewUrl = `/auction/${auction.id}/attachments/${attachment.id}/preview`;
            const mimeType = attachment.mimeType || "";
            const sizeLabel = formatFileSize(attachment.size);
            const previewable = isPreviewableMime(mimeType);
            const encodedName = encodeURIComponent(attachment.originalName ?? "");
            const previewButton = previewable
              ? `<button type="button"
                  class="attachment-preview"
                  data-download-url="${previewUrl}"
                  data-mime-type="${mimeType}"
                  data-original-name="${encodedName}">
                  미리보기
                </button>`
              : "";
            const disabledAttr = disableDownloads ? "disabled" : "";
            const canRemove = isOwner && String(auction.status).toLowerCase() === "scheduled";
            const removeButton = canRemove
              ? `<button type="button" class="attachment-remove" data-auction-id="${auction.id}" data-attachment-id="${attachment.id}">삭제</button>`
              : "";
            return `
              <li>
                <div class="attachment-meta">
                  <span class="attachment-name">${escapeHtml(attachment.originalName)}</span>
                  <span class="attachment-size">${sizeLabel}</span>
                </div>
                <div class="attachment-actions">
                  ${previewButton}
                  <button type="button" class="attachment-download" data-download-url="${downloadUrl}" ${disabledAttr}>
                    다운로드
                  </button>
                  ${removeButton}
                </div>
              </li>
            `;
          })
          .join("");
      }
    }

    if (els.bidHistory) {
      const bids = auction.recentBids || [];
      els.bidHistory.innerHTML = bids.length
        ? bids
            .map(
              (bid) =>
                `<li>${formatDateTime(bid.createdAt)} · ${bid.bidderNickname} (평판 ${formatReputation(
                  bid.bidderReputation
                )}) · ${formatCurrency(bid.amount)}</li>`
            )
            .join("")
        : "<li>최근 입찰 없음</li>";
    }

    if (els.bidForm) {
      els.bidForm.dataset.auctionId = auction.id;
      els.bidForm.querySelector('input[name="amount"]').value = "";
      const notice = els.bidForm.querySelector(".bid-status-message");
      const ownerNotice = els.bidForm.querySelector(".bid-owner-message");
      const duplicateNotice = els.bidForm.querySelector(".bid-duplicate-message");
      const amountInput = els.bidForm.querySelector('input[name="amount"]');
      const submitBtn = els.bidForm.querySelector('button[type="submit"]');
      const alreadyBid = Boolean(auction.userHasBid) && !isOwner; // 재입찰 허용 (서버가 금액 검증)
      if (notice) {
        if (isEnded) {
          notice.textContent =  "마감 시간이 지나 입찰이 불가능합니다.";
          notice.hidden = false;
        } else {
          notice.hidden = true;
        }
      }
      if (submitBtn) {
        submitBtn.textContent = t("auction.detail.submit","입찰하기");
        submitBtn.disabled = isEnded || isOwner; // 재입찰 가능
      }
      if (amountInput) {
        amountInput.disabled = isEnded || isOwner; // 재입찰 가능
      }
      if (ownerNotice) {
        if (isOwner) {
          ownerNotice.textContent = t(
            "auction.detail.ownerCannotBid",
            "자신이 등록한 경매에는 입찰할 수 없습니다."
          );
          ownerNotice.hidden = false;
        } else {
          ownerNotice.hidden = true;
        }
      }
      if (duplicateNotice) {
        duplicateNotice.hidden = true; // 재입찰 안내 비표시 (서버가 더 높은 금액만 허용)
      }
    }
    if (els.toggleWatchBtn) {
      els.toggleWatchBtn.dataset.auctionId = auction.id;
      const isWatching = Boolean(auction.watching);
      els.toggleWatchBtn.textContent = isWatching
       ? t("auction.detail.unwatch", "관심 해제")
        : t("auction.detail.watch", "관심등록");
      els.toggleWatchBtn.disabled = isOwner || isEnded;
      if (isOwner) {
        els.toggleWatchBtn.textContent = t(
          "auction.detail.watchDisabled",
          "관심등록 불가"
        );
      }
    }
    if (els.reportCurrentAuctionBtn) {
      els.reportCurrentAuctionBtn.disabled = !!isOwner;
      els.reportCurrentAuctionBtn.textContent = t(
        "auction.detail.report",
        "신고하기"
      );
    }
  };

  const prefillReportFromSelectedAuction = ({ includeBidAmount = false } = {}) => {
    try {
      ensureAuth();
    } catch (error) {
      return;
    }
    if (!state.selectedAuction) {
      notify(t("auction.detail.selectFirst", "경매 상세를 먼저 선택하세요."), "error");
      return;
    }
    if (!els.reportForm) {
      return;
    }

    if (
      state.user &&
      Number(state.selectedAuction.sellerUserId) === Number(state.user.id)
    ) {
      notify(
        t("auction.detail.ownerCannotReport", "자신의 경매는 신고할 수 없습니다."),
        "error"
      );
      return;
    }

    const auctionIdInput = els.reportForm.querySelector('input[name="auctionId"]');
    const nicknameInput = els.reportForm.querySelector('input[name="targetNickname"]');
    const categorySelect = els.reportForm.querySelector('select[name="category"]');

    if (auctionIdInput && state.selectedAuction.id) {
      auctionIdInput.value = state.selectedAuction.id;
    }
    if (nicknameInput && state.selectedAuction.sellerNickname) {
      nicknameInput.value = state.selectedAuction.sellerNickname;
    }
    if (categorySelect && (!categorySelect.value || categorySelect.value === "USER_CONDUCT")) {
      categorySelect.value = "CONTENT";
    }

    if (includeBidAmount && els.bidForm) {
      const amountInput = els.bidForm.querySelector('input[name="amount"]');
      if (amountInput) {
        const defaultAmount =
          state.selectedAuction.currentPrice ??
          state.selectedAuction.latestBid ??
          state.selectedAuction.startingPrice ??
          "";
        amountInput.value = defaultAmount !== "" ? Number(defaultAmount) : "";
        amountInput.focus();
      }
    }

    notify("신고 양식에 현재 경매 정보가 채워졌습니다.");
    document.getElementById("report-panel")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleReportCurrentAuctionClick = (event) => {
    event?.preventDefault?.();
    prefillReportFromSelectedAuction();
  };

  const handlePrefillReportClick = (event) => {
    event?.preventDefault?.();
    prefillReportFromSelectedAuction({ includeBidAmount: true });
  };

  const handleAttachmentPreviewClick = async (event) => {
    const button = event.target.closest(".attachment-preview");
    if (!button || button.disabled) {
      return;
    }
    event.preventDefault();
    const downloadUrl = button.dataset.downloadUrl;
    const mimeType = button.dataset.mimeType;
    let originalName = button.dataset.originalName || "";
    try {
      originalName = originalName ? decodeURIComponent(originalName) : "첨부 미리보기";
    } catch (error) {
      originalName = "첨부 미리보기";
    }

    if (!els.previewModal || !els.previewBody) {
      notify("미리보기를 사용할 수 없습니다.", "error");
      return;
    }
    if (!downloadUrl || !mimeType) {
      notify("미리보기를 열 수 없는 파일입니다.", "error");
      return;
    }
    if (!isPreviewableMime(mimeType)) {
      notify("미리보기를 지원하지 않는 파일 형식입니다.", "error");
      return;
    }
    // Attempt preview regardless; server will enforce access if needed

    openPreviewModal(originalName);
    setPreviewContent(
      `<p class="preview-status">${t("preview.loading", "미리보기를 불러오는 중입니다...")}</p>`
    );

    try {
      const response = await fetch(downloadUrl, { credentials: "include" });
      if (!response.ok) {
        let message;
        try {
          const payload = await response.json();
          message = payload?.message;
        } catch (error) {
          message = null;
        }
        throw new Error(message || `미리보기를 열 수 없습니다. (HTTP ${response.status})`);
      }
      const blob = await response.blob();
      openAttachmentPreviewFromBlob(blob, { mimeType, originalName });
    } catch (error) {
      closeAttachmentPreview();
      notify(error.message || "미리보기를 열 수 없습니다.", "error");
    }
  };

  const handleAttachmentDownloadClick = (event) => {
    const button = event.target.closest(".attachment-download");
    if (!button || button.disabled) {
      return;
    }
    event.preventDefault();
    const url = button.dataset.downloadUrl;
    if (!url) {
      return;
    }
    window.open(url, "_blank", "noopener");
  };

const loadAuctionDetails = async (auctionId) => {
  try {
    const details = await jsonRequest(`/auction/${auctionId}`);
    const watching = state.watchlist.some((item) => item.id === details.id);
    state.selectedAuction = { ...details, watching };
    // Record recent viewed for authenticated users
    try {
      ensureAuth();
      await jsonRequest('/user/recent-viewed', { method: 'POST', body: { auctionId: details.id } });
      loadRecentViewed().catch(() => {});
    } catch (_) {}
    renderAuctionDetail();
    // 상세 열리자마자 입찰 폼으로 부드럽게 스크롤
    if (els.bidForm) {
      setTimeout(() => {
        try {
          els.bidForm.scrollIntoView({ behavior: "smooth", block: "start" });
        } catch {}
      }, 50);
    }
  } catch (error) {
    notify(error.message, "error");
  }
};

  const handleRealtimeBid = ({ auctionId, bid, auction }) => {
    const id = normaliseAuctionId(auctionId);
    if (!id) return;

    const patch = {};
    if (auction && typeof auction === "object") {
      if (auction.currentPrice !== undefined) patch.currentPrice = auction.currentPrice;
      if (auction.bidCount !== undefined) patch.bidCount = auction.bidCount;
      if (auction.endAt) patch.endAt = auction.endAt;
      if (auction.extendedUntil) patch.extendedUntil = auction.extendedUntil;
      if (auction.winnerNickname !== undefined)
        patch.winnerNickname = auction.winnerNickname;
      if (auction.winnerReputation !== undefined)
        patch.winnerReputation = auction.winnerReputation;
      if (auction.sellerReputation !== undefined)
        patch.sellerReputation = auction.sellerReputation;
      if (auction.watchersCount !== undefined)
        patch.watchersCount = auction.watchersCount;
    }

    const updates = patchAuctionCollections(id, patch);
    if (updates.auctions) {
      renderAuctions();
    }
    if (updates.watchlist) {
      renderWatchlist();
    }
    // Patch my bids items
    if (state.myBids && Array.isArray(state.myBids.items)) {
      let touched = false;
      state.myBids.items = state.myBids.items.map((item) => {
        const itemId = normaliseAuctionId(item.auctionId);
        if (itemId !== id) return item;
        touched = true;
        return {
          ...item,
          currentPrice: patch.currentPrice ?? item.currentPrice,
          bidCount: patch.bidCount ?? item.bidCount,
          endAt: patch.endAt ?? item.endAt,
          winnerNickname: patch.winnerNickname ?? item.winnerNickname,
        };
      });
      if (touched) renderMyBids();
    }
     if (!updates.auctions) {
      loadAuctions().catch((error) =>
        console.error("경매 목록을 새로고침하지 못했습니다.", error)
      );
    }
    if (!updates.auctions) {
      loadAuctions().catch((error) =>
        console.error("경매 목록을 새로고침하지 못했습니다.", error)
      );
    }

    if (state.selectedAuction && normaliseAuctionId(state.selectedAuction.id) === id) {
      state.selectedAuction = {
        ...state.selectedAuction,
        ...patch,
        bidCount: patch.bidCount ?? state.selectedAuction.bidCount,
        currentPrice: patch.currentPrice ?? state.selectedAuction.currentPrice,
        endAt: patch.endAt ?? state.selectedAuction.endAt,
        extendedUntil: patch.extendedUntil ?? state.selectedAuction.extendedUntil,
        watchersCount: patch.watchersCount ?? state.selectedAuction.watchersCount,
      };
      if (bid && typeof bid === "object") {
        state.selectedAuction.recentBids = prependBid(
          state.selectedAuction.recentBids,
          bid
        );
      }
      renderAuctionDetail();
      if (bid && bid.amount !== undefined) {
        notify(
          `입찰 갱신: ${formatCurrency(bid.amount)} (${bid.bidderNickname || "익명"})`
        );
      }
    }
  };

  const handleRealtimeAuctionExtended = ({ auctionId, endAt, extendedUntil }) => {
    const id = normaliseAuctionId(auctionId);
    if (!id) return;

    const patch = {
      endAt: endAt || extendedUntil,
      extendedUntil: extendedUntil || endAt,
    };

    const updates = patchAuctionCollections(id, patch);
    if (updates.auctions) {
      renderAuctions();
    }
    if (updates.watchlist) {
      renderWatchlist();
    }
    if (!updates.auctions) {
      loadAuctions().catch((error) =>
        console.error("경매 목록을 새로고침하지 못했습니다.", error)
      );
    }

    if (state.selectedAuction && normaliseAuctionId(state.selectedAuction.id) === id) {
      state.selectedAuction.endAt = patch.endAt ?? state.selectedAuction.endAt;
      state.selectedAuction.extendedUntil =
        patch.extendedUntil ?? state.selectedAuction.extendedUntil;
      renderAuctionDetail();
      notify("경매 마감 시간이 연장되었습니다.");
    }
  };

  const handleRealtimeAuctionEnded = ({
    auctionId,
    endAt,
    winnerNickname,
    amount,
    winnerReputation,
    sellerReputation,
  }) => {
    const id = normaliseAuctionId(auctionId);
    if (!id) return;

    const patch = {
      status: "ended",
    };
    if (endAt) {
      patch.endAt = endAt;
    }
    if (amount !== undefined) {
      patch.currentPrice = amount;
    }
    if (winnerNickname) {
      patch.winnerNickname = winnerNickname;
    }
    if (winnerReputation !== undefined) {
      patch.winnerReputation = winnerReputation;
    }
    if (sellerReputation !== undefined) {
      patch.sellerReputation = sellerReputation;
    }

    const updates = patchAuctionCollections(id, patch);
    if (updates.auctions) {
      renderAuctions();
    }
    if (updates.watchlist) {
      renderWatchlist();
    }
    if (!updates.auctions) {
      loadAuctions().catch((error) =>
        console.error("경매 목록을 새로고침하지 못했습니다.", error)
      );
    }

    if (state.selectedAuction && normaliseAuctionId(state.selectedAuction.id) === id) {
      state.selectedAuction = {
        ...state.selectedAuction,
        ...patch,
      };
      renderAuctionDetail();
      notify(
        winnerNickname
          ? `경매 종료: ${winnerNickname}님이 낙찰되었습니다.`
          : "경매가 종료되었습니다."
      );
    }
    if (state.myBids && Array.isArray(state.myBids.items)) {
      let touched = false;
      state.myBids.items = state.myBids.items.map((item) => {
        const itemId = normaliseAuctionId(item.auctionId);
        if (itemId !== id) return item;
        touched = true;
        return { ...item, ...patch };
      });
      if (touched) renderMyBids();
    }
  };

  const handleRealtimeWatchlist = ({ auctionId, watchersCount, userId, watched }) => {
    const id = normaliseAuctionId(auctionId);
    if (!id) return;

    const patch =
      watchersCount !== undefined
        ? {
            watchersCount,
          }
        : {};

    const updates = patchAuctionCollections(id, patch);
    if (updates.auctions) {
      renderAuctions();
    }
    if (updates.watchlist) {
      renderWatchlist();
    }

    const numericUserId = Number(userId);
    if (state.selectedAuction && normaliseAuctionId(state.selectedAuction.id) === id) {
      if (patch.watchersCount !== undefined) {
        state.selectedAuction.watchersCount = patch.watchersCount;
      }
      if (
        state.user &&
        Number.isFinite(numericUserId) &&
        Number(state.user.id) === numericUserId
      ) {
        state.selectedAuction.watching = !!watched;
      }
      renderAuctionDetail();
    }

    if (
      state.user &&
      Number.isFinite(numericUserId) &&
      Number(state.user.id) === numericUserId
    ) {
      loadWatchlist();
    }
  };

  const renderWatchlist = () => {
    if (!els.watchlistContainer) return;
    const items = state.watchlist || [];
    if (items.length === 0) {
      els.watchlistContainer.classList.add("empty");
      els.watchlistContainer.innerHTML = `<p>${t("watchlist.empty", "관심 목록이 비어있습니다.")}</p>`;
      return;
    }
  els.watchlistContainer.classList.remove("empty");
  els.watchlistContainer.innerHTML = items
    .map(
      (auction) => `
        <article class="card" data-auction-id="${auction.id}">
          <h3>${auction.title}</h3>
          <p>${auction.description}</p>
          <div class="auction-meta">
            <span>판매자: ${auction.sellerNickname} (평판 ${formatReputation(
              auction.sellerReputation
            )})</span>
            <span>현재가: ${formatCurrency(auction.currentPrice)}</span>
            <span>마감: ${formatDateTime(auction.endAt)}</span>
          </div>
          <div class="auction-action-buttons">
            <button type="button" class="details-btn" data-auction-id="${auction.id}">상세보기</button>
            <button type="button" class="watch-btn" data-auction-id="${auction.id}">관심 해제</button>
          </div>
        </article>
      `
    )
    .join("");
};

  const loadWatchlist = async () => {
    if (!els.watchlistContainer && !els.toggleWatchBtn) {
      return;
    }
    if (!state.user) {
      state.watchlist = [];
      renderWatchlist();
      return;
    }
    try {
      const data = await jsonRequest("/auction/watchlist");
      state.watchlist = data.items || [];
      renderWatchlist();
      scheduleWatchlistAlerts();
      if (state.selectedAuction) {
        const watching = state.watchlist.some((item) => item.id === state.selectedAuction.id);
        state.selectedAuction.watching = watching;
        renderAuctionDetail();
      }
    } catch (error) {
      notify(error.message, "error");
    }
  };

  // Alert 5 minutes before watched auction ends
  const scheduleWatchlistAlerts = () => {
    const items = state.watchlist || [];
    const now = Date.now();
    items.forEach((item) => {
      const id = (item && (item.id || item._id)) || null;
      const endAt = item && item.endAt ? new Date(item.endAt).getTime() : null;
      if (!id || !endAt) return;
      const remaining = endAt - now;
      if (remaining > 0 && remaining <= 5 * 60 * 1000 && !watchAlerted.has(id)) {
        notify(`관심 경매 마감 임박: ${item.title} (5분 전)`, "info");
        watchAlerted.add(id);
      }
    });
  };
  // poll for watchlist alerts every 30s
  setInterval(() => {
    try {
      scheduleWatchlistAlerts();
    } catch {}
  }, 30000);

  const renderMyBids = () => {
    if (!els.myBidsContainer) return;
    const data = state.myBids || {};
    const items = Array.isArray(data.items) ? data.items : [];
    if (items.length === 0) {
      els.myBidsContainer.classList.add("empty");
      els.myBidsContainer.innerHTML = "<p>입찰한 경매가 없습니다.</p>";
      return;
    }
    els.myBidsContainer.classList.remove("empty");
    els.myBidsContainer.innerHTML = items
      .map((item) => {
        const attachments = Array.isArray(item.attachments) ? item.attachments : [];
        const statusKey = String(item.status || "").toLowerCase();
        const isOngoing = statusKey === "active" || statusKey === "scheduled"; // 진행중 판단
        const attachmentsMarkup = attachments.length
          ? `<ul class="attachment-list">
              ${attachments
                .map((attachment) => {
                  const downloadUrl = `/auction/${item.auctionId}/attachments/${attachment.id}`;
                  const previewUrl = `/auction/${item.auctionId}/attachments/${attachment.id}/preview`;
                  const sizeLabel = formatFileSize(attachment.size);
                  const mimeType = attachment.mimeType || "";
                  const encodedName = encodeURIComponent(attachment.originalName ?? "");
                  const previewBtn = isPreviewableMime(mimeType)
                    ? `<button type="button" class="attachment-preview" data-download-url="${previewUrl}" data-mime-type="${mimeType}" data-original-name="${encodedName}">미리보기</button>`
                    : "";
                  const downloadDisabled = isOngoing ? "disabled" : "";
                  return `
                    <li>
                      <div class="attachment-meta">
                        <span class="attachment-name">${escapeHtml(attachment.originalName)}</span>
                        <span class="attachment-size">${sizeLabel}</span>
                      </div>
                      <div class="attachment-actions">
                        ${previewBtn}
                        <button type="button" class="attachment-download" data-download-url="${downloadUrl}" ${downloadDisabled}>다운로드</button>
                      </div>
                    </li>
                  `;
                })
                .join("")}
            </ul>`
          : '<p class="attachment-empty">첨부 자료 없음</p>';

        const reportDisabled = isOngoing ? "disabled" : "";
        const recommendDisabled = isOngoing ? "disabled" : "";
        const recommendBtn = state.user
          ? `<button type="button" class="recommend-btn" data-auction-id="${item.auctionId}" data-recommended="${item.recommendedByMe ? 'on' : 'off'}" ${recommendDisabled}>추천하기</button>`
          : "";
        const reportBtn = `<button type="button" class="report-bid-btn" data-auction-id="${item.auctionId}" data-target-nickname="${encodeURIComponent(
          item.sellerNickname || ""
        )}" ${reportDisabled}>신고하기</button>`;

        return `
          <article class="card bid-card" data-auction-id="${item.auctionId}">
            <h3>${escapeHtml(item.title || "제목 없음")}</h3>
            <div class="bid-card-meta">
              <span>내 입찰 금액: ${formatCurrency(item.latestBidAmount)}</span>
                <span>현재가: ${formatCurrency(Number(item.currentPrice ?? item.latestBidAmount ?? 0))}</span>
                ${item.bidCount !== undefined ? `<span>입찰 수: ${item.bidCount}</span>` : ""}
                <span>${formatDateTime(item.latestBidAt)}</span>
            </div>
            ${item.description ? `<div class="bid-description"><p>${escapeHtml(item.description)}</p></div>` : ""}
            ${attachmentsMarkup}
            <div class="bid-card-actions">
              ${reportBtn}
              <button type="button" class="delete-bid-btn" data-auction-id="${item.auctionId}">삭제하기</button>
              ${recommendBtn}
            </div>
          </article>
        `;
      })
      .join("");
    // Normalize recommend buttons to toggles for My Bids, use server state
    try {
      const btns = els.myBidsContainer.querySelectorAll('.recommend-btn');
      btns.forEach((b) => {
        b.classList.remove('recommend-btn');
        b.classList.add('recommend-toggle');
        const initial = b.getAttribute('data-recommended');
        b.dataset.state = (initial === 'on' || initial === 'off') ? initial : (b.dataset.state || 'off');
        b.textContent = b.dataset.state === 'on' ? '추천 취소' : '추천하기';
        if (!b.nextElementSibling || !b.nextElementSibling.classList || !b.nextElementSibling.classList.contains('recommend-status')) {
          b.insertAdjacentHTML('afterend', '<div class="recommend-status" aria-live="polite" hidden></div>');
        }
      });
    } catch {}
  };

  const loadMyBids = async (status) => {
    if (!els.myBidsContainer) {
      return;
    }
    if (!state.user) {
      state.myBids = {
        items: [],
        total: 0,
        page: 1,
        pageSize: state.myBids?.pageSize ?? 20,
      };
      renderMyBids();
      return;
    }
    try {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      const data = await jsonRequest(`/auction/my/bids${qs}`);
      state.myBids = {
        items: data.items || [],
        total: data.total ?? 0,
        page: data.page ?? 1,
        pageSize: data.pageSize ?? 10,
      };
      renderMyBids();
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const deleteMyBid = async (auctionId) => {
    try {
      ensureAuth();
    } catch (error) {
      return;
    }
    if (!auctionId) return;
    if (!window.confirm("이 입찰 내역을 삭제하시겠습니까?")) {
      return;
    }
    try {
      await jsonRequest(`/auction/${auctionId}/bids/my`, { method: "DELETE" });
      notify("입찰 내역이 삭제되었습니다.");
      const refreshTasks = [loadMyBids(), loadAuctions()];
      if (state.selectedAuction?.id === auctionId) {
        refreshTasks.push(loadAuctionDetails(auctionId));
      }
      await Promise.all(refreshTasks);
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const deleteOwnAuction = async (auctionId) => {
    try {
      ensureAuth();
    } catch (error) {
      return;
    }
    if (!auctionId) {
      return;
    }
    // Load latest details to check if there are any bids
    let details = null;
    try {
      details = await jsonRequest(`/auction/${auctionId}`);
    } catch (_) {
      details = null;
    }
    const hasBids = Number(details?.bidCount || 0) > 0;
    if (hasBids) {
      const card = document.querySelector(`.my-auction-card[data-auction-id="${auctionId}"]`);
      const statusEl = card?.querySelector('[data-role="cancel-status"]');
      if (statusEl) {
        statusEl.textContent = "입찰자가 있어 경매 취소가 불가능합니다.";
        statusEl.dataset.type = "error";
        statusEl.hidden = false;
      } else {
        notify("입찰자가 있어 경매 취소가 불가능합니다.", "error");
      }
      return;
    }
    const confirmMessage = "삭제하시겠습니까?";
    if (!window.confirm(confirmMessage)) return;
    try {
      // Soft delete endpoint
      await jsonRequest(`/auction/${auctionId}/hard`, { method: "DELETE" });
      notify("경매가 취소되었습니다.");
      const refreshTasks = [loadSellerDashboard()];
      if (els.watchlistContainer || els.toggleWatchBtn) {
        refreshTasks.push(loadWatchlist());
      }
      refreshTasks.push(loadAuctions());
      if (state.selectedAuction?.id === auctionId) {
        state.selectedAuction = null;
        renderAuctionDetail();
      }
      await Promise.all(refreshTasks);
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const renderReputation = () => {
    if (!els.reputationLog) return;
    if (!state.reputation.length) {
      els.reputationLog.classList.add("empty");
      els.reputationLog.innerHTML = "<p>데이터가 없습니다.</p>";;
      return;
    }
    els.reputationLog.classList.remove("empty");
    els.reputationLog.innerHTML = `
      <ul class="simple-list">
        ${state.reputation
          .map(
            (event) =>
              `<li>${formatDateTime(event.created_at)} · ${event.reason} (${event.delta > 0 ? "+" : ""}${event.delta}) → ${event.resulting_score}</li>`
          )
          .join("")}
      </ul>
    `;
  };

  const loadReputation = async () => {
    if (!els.reputationLog) {
      return;
    }
    if (!state.user) {
      state.reputation = [];
      renderReputation();
      return;
    }
    try {
      const data = await jsonRequest("/user/reputation/history");
      state.reputation = data.items || [];
      renderReputation();
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const renderMyAuctions = () => {
    if (!els.myAuctionsContainer) {
      return;
    }
    const items = state.seller?.items || [];
    if (!items.length) {
      els.myAuctionsContainer.classList.add("empty");
      els.myAuctionsContainer.innerHTML = `<p>${t(
        "myAuctions.empty",
        "등록한 경매가 없습니다."
      )}</p>`;
      return;
    }
    els.myAuctionsContainer.classList.remove("empty");
    els.myAuctionsContainer.innerHTML = items
      .map((auction) => {
        const auctionId = auction.id;
        const status = auction.status;
        const statusLabel = t(`auction.status.${status}`, status);
         const detailLabel = t("myAuctions.view", "상세보기");
        const deleteLabel = t("myAuctions.delete", "경매 취소");
        const editLabel = "수정";
        const cancelButton = `<button type="button" class="delete-auction-btn" data-auction-id="${auctionId}">${deleteLabel}</button>`;
        const detailButton = `<button type="button" class="details-btn" data-auction-id="${auctionId}">${detailLabel}</button>`;
        const editButton = `<button type="button" class="edit-auction-btn" data-auction-id="${auctionId}">${editLabel}</button>`;
        return `
          <article class="card my-auction-card" data-auction-id="${auctionId}">
            <div class="card-header">
              <h3>${escapeHtml(auction.title)}</h3>
              <span class="status-pill status-${status}">${statusLabel}</span>
            </div>
            <div class="auction-meta">
              <span>시작: ${formatDateTime(auction.startAt)}</span>
              <span>마감: ${formatDateTime(auction.endAt)}</span>
              <span>현재가: ${formatCurrency(auction.currentPrice)}</span>
              <span>입찰 ${auction.bidCount || 0}회 · 관심 ${auction.watchersCount || 0}명</span>
            </div>
            <div class="card-actions">
              ${detailButton}
              ${editButton}
              ${cancelButton}
            </div>
            <p class="form-status" data-role="cancel-status" hidden></p>
          </article>
        `;
      })
      .join("");
  };

  const renderSeller = () => {
    if (!els.sellerSummary && !els.myAuctionsContainer) {
      return;
    }
    if (!state.seller) {
      if (els.sellerSummary) {
        els.sellerSummary.classList.add("empty");
        els.sellerSummary.innerHTML = `<p>${t("seller.empty", "판매자 정보가 없습니다.")}</p>`;
      }
      renderMyAuctions();
      return;
    }
    if (els.sellerSummary) {
      els.sellerSummary.classList.remove("empty");
      const { summary = {}, items = [], purchases = [] } = state.seller;
      const totals = summary.totals || {};
       const totalLabel = t("seller.summary.total", "전체 경매");
      const revenueLabel = t("seller.summary.revenue", "총 매출 (종료 경매)");
      const recentLabel = t("seller.recent", "최근 경매");
      const purchasesLabel = t("seller.purchases", "최근 낙찰한 경매");
      els.sellerSummary.innerHTML = `
        <div class="info-list">
          <strong>${totalLabel}: ${summary.total || 0}</strong>
          <span>${t("auction.status.active", "진행 중")}: ${totals.active || 0} / ${t(
        "auction.status.scheduled",
        "시작 예정"
      )}: ${totals.scheduled || 0} / ${t("auction.status.ended", "종료")}: ${
        totals.ended || 0
      }</span>
          <span>${revenueLabel}: ${formatCurrency(summary.totalRevenue || 0)}</span>
        </div>
        ${
          items.length
            ? `<div class="card-subsection">
                <h4>${recentLabel}</h4>
                <ul class="simple-list">
                  ${items
                    .slice(0, 5)
                  .map((auction) => {
                    const statusLabel = t(`auction.status.${auction.status}`, auction.status);
                    return `<li>${formatDateTime(auction.startAt)} · ${escapeHtml(
                      auction.title
                    )} (${statusLabel})</li>`;
                  })
                    .join("")}
                </ul>
              </div>`
            : ""
        }
        ${
          purchases.length
            ? `<div class="card-subsection">
                <h4>${purchasesLabel}</h4>
                <ul class="simple-list">
                  ${purchases
                    .slice(0, 5)
                  .map((auction) => {
                    const statusLabel = t(`auction.status.${auction.status}`, auction.status);
                    return `<li>${formatDateTime(auction.endAt)} · ${escapeHtml(
                      auction.title
                    )} (${formatCurrency(auction.currentPrice)}) · ${statusLabel}</li>`;
                  })
                    .join("")}
                </ul>
              </div>`
            : `<p>${t("seller.purchases.empty", "낙찰한 경매가 없습니다.")}</p>`
        }
      `;
    }
    renderMyAuctions();
  };

  const renderDashboardChart = () => {
    const stats = state.dashboard;
    const canvas = els.dashboardChartCanvas;
    if (!canvas || !stats) {
      if (els.dashboardChart) {
        els.dashboardChart.hidden = false;
        els.dashboardChart.classList.add("empty");
        els.dashboardChart.innerHTML = `<p>${t(
          "dashboard.activity.empty",
          "데이터를 불러오는 중입니다."
        )}</p>`;
      }
      return;
    }

    // Hide fallback
    if (els.dashboardChart) {
      els.dashboardChart.hidden = true;
    }

    const labels = [
      t("dashboard.metric.bids", "입찰 횟수"),
      t("dashboard.metric.listings", "등록한 경매"),
      t("dashboard.metric.watch", "관심 매물"),
    ];
    const dataValues = [
      Number(stats.bidCount || 0),
      Number(stats.listingCount || 0),
      Number(stats.watchCount || 0),
    ];

    if (state.dashboardChartInstance) {
      try {
        state.dashboardChartInstance.destroy();
      } catch {}
      state.dashboardChartInstance = null;
    }

    const ctx = canvas.getContext("2d");
    const chartData = {
      labels,
      datasets: [
        {
          label: t("dashboard.activity", "활동 요약"),
          data: dataValues,
          backgroundColor: [
            getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim() || "#2563eb",
            "rgba(37, 99, 235, 0.75)",
            "rgba(37, 99, 235, 0.5)",
          ],
          borderRadius: 8,
          borderSkipped: false,
        },
      ],
    };

    const axisColorVar = getComputedStyle(document.body).getPropertyValue("--color-muted").trim() || "#64748b";
    const textColorVar = getComputedStyle(document.body).getPropertyValue("--color-text").trim() || "#1f2933";
    const isDark = document.body.classList.contains("theme-dark");
    const axisColor = isDark ? "#555" : axisColorVar;
    const textColor = isDark ? "#e0e0e0" : textColorVar;

    state.dashboardChartInstance = new (window.Chart || Chart)(ctx, {
      type: "bar",
      data: chartData,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        datasets: {
          bar: {
            barThickness: 40,
          },
        },
        scales: {
          x: {
            ticks: { color: textColor },
            grid: { color: axisColor },
            title: { display: true, text: t("dashboard.axis.x", "Metric"), color: textColor, font: { weight: "bold" } },
          },
          y: {
            beginAtZero: true,
            ticks: { color: textColor, precision: 0 },
            grid: { color: axisColor, drawBorder: false },
            title: { display: true, text: t("dashboard.axis.y", "Count"), color: textColor, font: { weight: "bold" } },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: true },
        },
      },
    });
  };

  const loadDashboardStats = async (showToast = false) => {
    if (!els.dashboardChart) {
      return;
    }
    if (!state.user) {
      state.dashboard = null;
      renderDashboardChart();
      return;
    }
    try {
      const stats = await jsonRequest("/user/dashboard/stats");
      state.dashboard = stats;
      renderDashboardChart();
      if (showToast) {
        notify(t("dashboard.activity.updated", "활동 요약을 갱신했습니다."));
      }
    } catch (error) {
      state.dashboard = null;
      renderDashboardChart();
      notify(error.message, "error");
    }
  };

  // Wallet charge helpers
  const showWalletStatus = (message, type = "info") => {
    if (!els.walletStatus) return;
    if (!message) {
      els.walletStatus.textContent = "";
      els.walletStatus.hidden = true;
      return;
    }
    els.walletStatus.textContent = message;
    els.walletStatus.dataset.type = type;
    els.walletStatus.hidden = false;
  };

  const renderWalletHistory = () => {
    const container = els.walletHistoryContainer;
    if (!container) return;
    const data = state.walletHistory || { items: [] };
    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      container.classList.add("empty");
      container.innerHTML = "<p>지갑 내역이 없습니다.</p>";
      return;
    }
    container.classList.remove("empty");
    const rows = items
      .map((tx) => {
        const when = formatDateTime(tx.created_at || tx.createdAt);
        const type = String(tx.type || "");
        const amount = formatCurrency(tx.amount || 0);
        const desc = tx.description ? ` - ${escapeHtml(tx.description)}` : "";
        return `<li>${when} · ${type} · ${amount}${desc}</li>`;
      })
      .join("");
    container.innerHTML = `<ul class="simple-list">${rows}</ul>`;
  };

  const loadWalletHistory = async () => {
    if (!els.walletHistoryContainer) return;
    if (!state.user) {
      state.walletHistory = { items: [] };
      renderWalletHistory();
      return;
    }
    try {
      const data = await jsonRequest("/user/wallet/history");
      state.walletHistory = data || { items: [] };
      renderWalletHistory();
    } catch (error) {
      state.walletHistory = { items: [] };
      renderWalletHistory();
      notify(error.message, "error");
    }
  };

  // Edit auction helpers
  const showEditStatus = (message = "", type = "info") => {
    const el = els.editStatus;
    if (!el) return;
    if (!message) {
      el.textContent = "";
      el.hidden = true;
      return;
    }
    el.textContent = message;
    el.dataset.type = type;
    el.hidden = false;
  };

  const openEditModal = async (auctionId) => {
    if (!els.editModal || !els.editForm) return;
    showEditStatus("");
    els.editForm.reset();
    els.editForm.elements.auctionId.value = auctionId;
    try {
      const data = await jsonRequest(`/auction/${auctionId}`);
      els.editForm.elements.title.value = data.title || "";
      els.editForm.elements.description.value = data.description || "";
      const tagsInput = els.editForm.elements.tags;
      const tagString = Array.isArray(data.tags) ? data.tags.join(", ") : (data.tags || "");
      if (tagsInput) tagsInput.value = tagString;
      // Populate starting price and start time if present
      if (els.editForm.elements.startingPrice) {
        const sp = Number(data.startingPrice || data.currentPrice || 0);
        els.editForm.elements.startingPrice.value = Number.isFinite(sp) && sp > 0 ? sp : "";
      }
      if (els.editForm.elements.startAt) {
        try {
          const start = data.startAt ? new Date(data.startAt) : null;
          if (start && !Number.isNaN(start.getTime())) {
            const tz = new Date(start.getTime() - start.getTimezoneOffset() * 60000)
              .toISOString()
              .slice(0, 16);
            els.editForm.elements.startAt.value = tz;
          } else {
            els.editForm.elements.startAt.value = "";
          }
        } catch (_) {
          els.editForm.elements.startAt.value = "";
        }
      }
      // endAt shown empty by default; user fills only for extension
    } catch (error) {
      notify(error.message || "수정 정보를 불러오지 못했습니다.", "error");
      return;
    }
    els.editModal.hidden = false;
    document.body.classList.add("modal-open");
  };

  const closeEditModal = () => {
    if (!els.editModal) return;
    els.editModal.hidden = true;
    document.body.classList.remove("modal-open");
    showEditStatus("");
  };

  const submitEditAuction = async (event) => {
    event.preventDefault();
    if (!els.editForm) return;
    try { ensureAuth(); } catch { return; }
    const form = els.editForm;
    const auctionId = form.elements.auctionId.value;
    const title = form.elements.title.value.trim();
    const description = form.elements.description.value.trim();
    const tagsRaw = form.elements.tags.value.trim();
    const endAtRaw = form.elements.endAt.value;
    const startingPriceRaw = form.elements.startingPrice ? form.elements.startingPrice.value : "";
    const startAtRaw = form.elements.startAt ? form.elements.startAt.value : "";
    showEditStatus("", "info");
    // Fetch current to compare
    let current;
    try { current = await jsonRequest(`/auction/${auctionId}`); } catch { current = null; }
    const tasks = [];
    if (current) {
      if (title && title !== current.title) {
        tasks.push(jsonRequest(`/auction/${auctionId}/title`, { method: "PUT", body: { title } }));
      }
      if (description && description !== current.description) {
        tasks.push(jsonRequest(`/auction/${auctionId}/description`, { method: "PUT", body: { description } }));
      }
      if (tagsRaw) {
        const currTags = Array.isArray(current.tags) ? current.tags.join(", ") : (current.tags || "");
        if (tagsRaw !== currTags) {
          tasks.push(jsonRequest(`/auction/${auctionId}/tags`, { method: "PUT", body: { tags: tagsRaw } }));
        }
      }
      if (endAtRaw) {
        // Convert datetime-local (local) to ISO
        const local = new Date(endAtRaw);
        if (!Number.isNaN(local.getTime())) {
          const iso = new Date(local.getTime() - local.getTimezoneOffset() * 60000).toISOString();
          tasks.push(jsonRequest(`/auction/${auctionId}/deadline`, { method: "PUT", body: { endAt: iso } }));
        }
      }
      if (startingPriceRaw) {
        const value = Number(startingPriceRaw);
        if (Number.isFinite(value) && value > 0 && value !== Number(current.startingPrice)) {
          tasks.push(
            jsonRequest(`/auction/${auctionId}/starting-price`, {
              method: "PUT",
              body: { startingPrice: value },
            })
          );
        }
      }
      if (startAtRaw) {
        const local = new Date(startAtRaw);
        if (!Number.isNaN(local.getTime())) {
          const iso = new Date(local.getTime() - local.getTimezoneOffset() * 60000).toISOString();
          // Only call if different from current.startAt
          const curr = current.startAt ? new Date(current.startAt) : null;
          const isoCurr = curr && !Number.isNaN(curr.getTime())
            ? new Date(curr.getTime() - curr.getTimezoneOffset() * 60000).toISOString()
            : null;
          if (!isoCurr || iso.slice(0, 16) !== (isoCurr.slice ? isoCurr.slice(0, 16) : isoCurr)) {
            tasks.push(
              jsonRequest(`/auction/${auctionId}/start-at`, {
                method: "PUT",
                body: { startAt: iso },
              })
            );
          }
        }
      }
    }
    if (!tasks.length) {
      showEditStatus("변경된 내용이 없습니다.", "info");
      return;
    }
    try {
      await Promise.all(tasks);
      showEditStatus("수정되었습니다.", "success");
      notify("수정되었습니다.");
      await Promise.all([loadSellerDashboard(), loadAuctions()]);
      closeEditModal();
    } catch (error) {
      showEditStatus(error.message || "수정 실패", "error");
    }
  };

  const handleWalletChargeClick = async (event) => {
    const btn = event.target.closest(".wallet-charge-btn");
    if (!btn) return;
    event.preventDefault();
    try {
      ensureAuth();
    } catch {
      return;
    }
    const method = btn.dataset.method || "";
    const amountInput = els.walletChargeForm?.elements?.amount;
    const amount = Number(amountInput?.value || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
       showWalletStatus("충전 금액을 입력해 주세요.", "error");
      return;
    }
    try {
      await jsonRequest("/user/wallet/charge", { method: "POST", body: { amount, method } });
      showWalletStatus("충전되었습니다.", "success");
      notify("충전되었습니다.");
      if (amountInput) amountInput.value = "";
      await loadProfile(false);
      await loadWalletHistory();
    } catch (error) {
      showWalletStatus(error.message || "충전 실패", "error");
    }
  };

  const loadSellerDashboard = async () => {
    if (!els.sellerSummary && !els.myAuctionsContainer) {
      return;
    }
    if (!state.user) {
      state.seller = null;
      renderSeller();
      return;
    }
    try {
      const data = await jsonRequest("/auction/seller/dashboard");
      state.seller = data;
      renderSeller();
    } catch (error) {
      if (error.status === 401) {
        state.seller = null;
        renderSeller();
        return;
      }
      notify(error.message, "error");
    }
  };

  const submitSignup = async (event) => {
    event.preventDefault();
    const formData = new FormData(event.target);
    const payload = Object.fromEntries(formData.entries());
    try {
      await jsonRequest("/user/signup", { method: "POST", body: payload });
      notify("회원가입이 완료되었습니다.");
      event.target.reset();
      await loadProfile(true);
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const submitLogin = async (event) => {
    event.preventDefault();
    const formData = new FormData(event.target);
    const payload = Object.fromEntries(formData.entries());
    try {
      await jsonRequest("/user/login", { method: "POST", body: payload });
      notify("로그인 되었습니다.");
      event.target.reset();
      await loadProfile(true);
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const submitLogout = async () => {
    try {
      await jsonRequest("/user/logout", { method: "POST" });
      state.user = null;
      state.watchlist = [];
      state.reputation = [];
      state.seller = null;
      state.selectedAuction = null;
      state.settings = null;
      state.dashboard = null;
      closeAttachmentPreview();
      renderProfile();
      renderWatchlist();
      renderReputation();
      renderSeller();
      renderAuctionDetail();
      renderSettings();
      renderDashboardChart();
      applyTheme(SETTINGS_DEFAULTS.theme, SETTINGS_DEFAULTS.accentColor);
      applyLanguage(SETTINGS_DEFAULTS.language);
      notify("로그아웃 되었습니다.");
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const submitPasswordChange = async (event) => {
    event.preventDefault();
    try { ensureAuth(); } catch { return; }
    if (!els.passwordForm) return;
    const form = els.passwordForm;
    const currentPassword = form.elements.currentPassword?.value || "";
    const newPassword = form.elements.newPassword?.value || "";
    if (!currentPassword || !newPassword) {
      showPasswordStatus("현재/새 비밀번호를 입력해 주세요.", "error");
      return;
    }
    try {
      await jsonRequest("/user/password", { method: "PUT", body: { currentPassword, newPassword } });
      form.reset();
      showPasswordStatus("비밀번호가 변경되었습니다.", "success");
      notify("비밀번호가 변경되었습니다.");
    } catch (error) {
      showPasswordStatus(error.message || "변경 실패", "error");
    }
  };

  const submitNicknameUpdate = async (event) => {
    event.preventDefault();
    ensureAuth();
    const formData = new FormData(event.target);
    const nickname = formData.get("nickname");
    try {
      const result = await jsonRequest("/user/nickname", {
        method: "PATCH",
        body: { nickname },
      });
      if (result?.nickname) {
        notify("닉네임이 변경되었습니다.");
        await loadProfile();
      }
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const requestNicknameSuggestion = async () => {
    try {
      const suggestion = await jsonRequest("/user/nickname/suggestion");
      if (suggestion?.nickname && els.nicknameInput) {
        els.nicknameInput.value = suggestion.nickname;
      }
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const submitCreateAuction = async (event) => {
    event.preventDefault();
    ensureAuth();
    const formData = new FormData(event.target);
    ["startAt", "endAt"].forEach((field) => {
      const value = formData.get(field);
      if (value) {
        const iso = new Date(value).toISOString();
        formData.set(field, iso);
      }
    });
    const tags = formData.get("tags");
    if (tags) {
      formData.set("tags", tags);
    }
    try {
      await multipartRequest("/auction", formData);
      notify("경매가 생성되었습니다.");
      event.target.reset();
      await Promise.all([loadAuctions(), loadSellerDashboard()]);
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const submitBid = async (event) => {
    event.preventDefault();
    ensureAuth();
    if (!els.bidForm) return;
    const auctionId = els.bidForm.dataset.auctionId;
    if (!auctionId) {
       notify("경매 상세를 먼저 선택하세요.", "error");
      return;
    }
    const formData = new FormData(els.bidForm);
    const amount = Number(formData.get("amount"));
    if (!Number.isFinite(amount) || amount <= 0) {
      notify("올바른 금액을 입력하세요.", "error");
      return;
    }
    try {
      await jsonRequest(`/auction/${auctionId}/bids`, {
        method: "POST",
        body: { amount },
      });
     notify("입찰이 완료되었습니다.");
      els.bidForm.reset();
      await Promise.all([
        loadAuctionDetails(auctionId),
        loadAuctions(),
        loadWatchlist(),
        loadMyBids(),
      ]);
    } catch (error) {
      notify(error.message, "error");
       if (error.status === 409 && /이미 구매한 족보/.test(error.message || "")) {
        if (state.selectedAuction && state.selectedAuction.id === auctionId) {
          state.selectedAuction.userHasBid = true;
          renderAuctionDetail();
        } else {
          await loadAuctionDetails(auctionId);
        }
      }
    }
  };

  const toggleWatch = async (auctionId) => {
    ensureAuth();
    try {
      const result = await jsonRequest(`/auction/${auctionId}/watch`, { method: "POST" });
      if (result?.watched) {
        notify("관심 목록에 추가되었습니다.");
      } else {
        notify("관심 목록에서 제거되었습니다.");
      }
      await loadWatchlist();
      if (state.selectedAuction?.id === auctionId) {
        state.selectedAuction.watching = result?.watched;
        state.selectedAuction.watchersCount = result?.watchersCount ?? 0;
        renderAuctionDetail();
      }
      await loadAuctions();
    } catch (error) {
      if (error.status === 400 && /Sellers cannot watch/.test(error.message || "")) {
        notify("내가 등록한 경매는 관심 목록에 추가할 수 없습니다.", "error");
        return;
      }
      notify(error.message, "error");
    }
  };

  const submitReport = async (event) => {
    event.preventDefault();
    setReportStatusMessage();
    ensureAuth();
    const formData = new FormData(event.target);
    const payload = Object.fromEntries(formData.entries());
    const targetNickname = (payload.targetNickname || "").trim();
    const auctionId = (payload.auctionId || "").trim();
    const description = (payload.description || "").trim();
    if (!targetNickname && !auctionId) {
      const message = "닉네임 또는 경매 ID를 입력해 주세요.";
      notify(message, "error");
      setReportStatusMessage(message, "error");
      return;
    }
    if (!description) {
      const message = "신고 내용을 입력해 주세요.";
      notify(message, "error");
      setReportStatusMessage(message, "error");
      return;
    }

    const requestBody = {
      category: (payload.category || "OTHER").toUpperCase(),
      description,
    };
    if (targetNickname) {
      requestBody.targetNickname = targetNickname;
    }
    if (auctionId) {
      requestBody.auctionId = auctionId;
    }

    try {
      await jsonRequest("/admin/reports", { method: "POST", body: requestBody });
       notify("신고가 접수되었습니다.");
      setReportStatusMessage("신고가 접수되었습니다.", "success");
      event.target.reset();
    } catch (error) {
      notify(error.message, "error");
      setReportStatusMessage(error.message || "신고를 제출하지 못했습니다.", "error");
    }
  };

  const loadAdminReports = async (event) => {
    event.preventDefault();
    ensureAuth();
    const page = Number(new FormData(event.target).get("page")) || 1;
    try {
      const data = await jsonRequest(`/admin/reports?page=${page}`);
      state.admin.reports = data.items || [];
      els.adminResults.classList.remove("empty");
      const listMarkup = state.admin.reports.length
        ? state.admin.reports
            .map((report) => {
              const reporterLabel = report.reporter?.nickname
                ? `${report.reporter.nickname} (#${report.reporter.userId})`
                : report.reporter?.userId
                ? `#${report.reporter.userId}`
                : "-";
              const reportedLabel = report.reportedUser
                ? report.reportedUser.userId
                  ? `${report.reportedUser.nickname || "익명"} (#${report.reportedUser.userId})`
                  : report.reportedUser.nickname || "-"
                : "-";
              const auctionLabel = report.auction
                ? `${report.auction.title || "경매"} (${report.auction.id})`
                : "지정되지 않음";
      // Determine processed label by status first; fall back to resolver info
      const statusKey = String(report.status || "PENDING").toUpperCase();
      const isProcessed = statusKey !== "PENDING"; // RESOLVED or DISMISSED
      const resolvedWhen = (report && report.resolvedBy && report.resolvedBy.at) || report.updatedAt || report.createdAt;
      const resolvedByWho = report && report.resolvedBy
        ? (report.resolvedBy.nickname
            ? `관리자 ${report.resolvedBy.nickname}`
            : report.resolvedBy.userId
            ? `관리자 #${report.resolvedBy.userId}`
            : null)
        : null;
      const resolvedLabel = isProcessed
        ? `${resolvedByWho || "처리됨"} · ${formatDateTime(resolvedWhen)}${
            report.resolution ? ` (${report.resolution})` : ""
          }`
        : report.resolution
        ? report.resolution
        : "미처리";

              const categoryLabel = escapeHtml(formatReportCategory(report.category));
              const statusLabel = escapeHtml(formatReportStatus(report.status));
              const safeReporter = escapeHtml(reporterLabel);
              const safeReported = escapeHtml(reportedLabel);
              const safeAuction = escapeHtml(auctionLabel);
              const safeDescription = escapeHtml(report.description);
              const safeResolved = escapeHtml(resolvedLabel);

              return `
                <li>
                   <strong>#${report.id}</strong> · ${categoryLabel} · ${statusLabel}<br />
                  대상: ${safeReported}<br />
                  관련 경매: ${safeAuction}<br />
                  신고자: ${safeReporter}<br />
                  내용: ${safeDescription}
                  <br />처리: ${safeResolved}
                </li>
              `;
            })
            .join("")
        :"<li>신고가 없습니다.</li>";
      els.adminResults.innerHTML = `
        <h3>신고 목록</h3>
        <ul class="simple-list">
          ${listMarkup}
        </ul>
      `;
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const submitResolveReport = async (event) => {
    event.preventDefault();
    ensureAuth();
    const formData = new FormData(event.target);
    const reportId = formData.get("reportId");
    const payload = {
      status: formData.get("status"),
      resolution: formData.get("resolution"),
    };
    const auctionIdRaw = formData.get("auctionId");
    const auctionId = auctionIdRaw && String(auctionIdRaw).trim();
    if (auctionId) {
      payload.auctionId = auctionId;
    }
    const reportedUserIdRaw = formData.get("reportedUserId");
    const reportedUserId = reportedUserIdRaw !== null && reportedUserIdRaw !== ""
      ? Number(reportedUserIdRaw)
      : null;
    if (Number.isFinite(reportedUserId)) {
      payload.reportedUserId = reportedUserId;
    }
    try {
      await jsonRequest(`/admin/reports/${reportId}/resolve`, {
        method: "POST",
        body: payload,
      });
      notify("신고 상태가 갱신되었습니다.");
      event.target.reset();
      if (els.adminReportForm) {
        els.adminReportForm.dispatchEvent(new Event("submit"));
      }
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const submitReveal = async (event) => {
    event.preventDefault();
    ensureAuth();
    const formData = new FormData(event.target);
    const payload = Object.fromEntries(formData.entries());
    try {
      const info = await jsonRequest("/admin/reveal-identity", {
        method: "POST",
        body: payload,
      });
      state.admin.reveal = info;
      els.adminResults.classList.remove("empty");
      els.adminResults.innerHTML = `
         <h3>신원 확인 결과</h3>
        <ul class="info-list">
          <dt>학번</dt><dd>${info.studentId}</dd>
          <dt>이름</dt><dd>${info.realName}</dd>
          <dt>이메일</dt><dd>${info.email}</dd>
          <dt>평판</dt><dd>${info.reputation}</dd>
        </ul>
      `;
    } catch (error) {
      notify(error.message, "error");
    }
  };

  const renderAuditRow = (row, type) => {
    const when = formatDateTime(row.created_at);
    const esc = (v) => escapeHtml(String(v ?? ''));
    if (type === 'bids') {
      return `
        <li>
          <div><strong>${when}</strong></div>
          <div>입찰자 ID ${esc(row.user_id)} (${esc(row.nickname || '-')}) · 금액 ${formatCurrency(Number(row.amount || 0))}</div>
          <div>경매 ID ${esc(row.auction_mongo_id)} · 입찰 ID ${esc(row.bid_mongo_id)}</div>
        </li>`;
    }
    if (type === 'file') {
      return `
        <li>
          <div><strong>${when}</strong></div>
          <div>사용자 ${esc(row.user_id)} · 동작 ${esc(row.action)}</div>
          <div>경매 ID ${esc(row.auction_mongo_id)} · 첨부 ID ${esc(row.attachment_id)}</div>
        </li>`;
    }
    if (type === 'admin') {
      return `
        <li>
          <div><strong>${when}</strong></div>
          <div>관리자 ${esc(row.admin_user_id)} → 대상 ${esc(row.target_user_id)} · 동작 ${esc(row.action)}</div>
          <div>사유 ${esc(row.reason || '-')}</div>
        </li>`;
    }
    return `<li><div><strong>${when}</strong></div><div><code>${esc(JSON.stringify(row))}</code></div></li>`;
  };

  const loadAuditLogs = async (event) => {
    event.preventDefault();
    ensureAuth();
    const formData = new FormData(event.target);
    const type = formData.get("type") || "bids";
    const page = Number(formData.get("page")) || 1;
    try {
      const pageSize = 10;
      const data = await jsonRequest(`/admin/audits?type=${encodeURIComponent(type)}&page=${page}&pageSize=${pageSize}`);
      state.admin.audit = data.items || [];
      els.adminResults.classList.remove("empty");
      els.adminResults.innerHTML = `
        <h3>감사 로그 (${type})</h3>
        <ul class="simple-list">
          ${
            state.admin.audit.length
              ? state.admin.audit.map((row) => renderAuditRow(row, type)).join("")
              : "<li>로그가 없습니다.</li>"
          }
        </ul>
      `;
    } catch (error) {
      notify(error.message, "error");
    }
  };

  // Admin delete handlers
  const adminDeleteAuction = async (event) => {
    event.preventDefault();
    try { ensureAuth(); } catch { return; }
    if (!state.user?.isAdmin) { notify('관리자 권한이 필요합니다.', 'error'); return; }
    const form = els.adminDeleteAuctionForm; if (!form) return;
    const id = (form.elements.auctionId?.value || '').trim();
    if (!id) { notify('경매 ID를 입력해 주세요.', 'error'); return; }
    if (!window.confirm('정말 삭제하시겠습니까?')) return;
    try {
      const res = await jsonRequest(`/admin/auction/${encodeURIComponent(id)}`, { method: 'DELETE' });
      notify(res?.message || '경매 삭제 완료');
      // If current detail is the deleted one, clear it
      if (state.selectedAuction && String(state.selectedAuction.id) === String(id)) {
        state.selectedAuction = null;
        renderAuctionDetail();
      }
      // Refresh lists
      try { await Promise.all([loadAuctions(), loadSellerDashboard()]); } catch {}
    } catch (e) {
      notify(e.message || '삭제 실패', 'error');
    }
  };

  const adminDeleteReport = async (event) => {
    event.preventDefault();
    try { ensureAuth(); } catch { return; }
    if (!state.user?.isAdmin) { notify('관리자 권한이 필요합니다.', 'error'); return; }
    const form = els.adminDeleteReportForm; if (!form) return;
    const id = (form.elements.reportId?.value || '').trim();
    if (!id) { notify('신고 ID를 입력해 주세요.', 'error'); return; }
    if (!window.confirm('정말 삭제하시겠습니까?')) return;
    try {
      const res = await jsonRequest(`/admin/report/${encodeURIComponent(id)}`, { method: 'DELETE' });
      notify(res?.message || '신고 내역 삭제 완료');
      // Reload reports list if present
      if (els.adminReportForm) {
        try { els.adminReportForm.dispatchEvent(new Event('submit')); } catch {}
      }
    } catch (e) {
      notify(e.message || '삭제 실패', 'error');
    }
  };

  const adminDeleteUser = async (event) => {
    event.preventDefault();
    try { ensureAuth(); } catch { return; }
    if (!state.user?.isAdmin) { notify('관리자 권한이 필요합니다.', 'error'); return; }
    const form = els.adminDeleteUserForm; if (!form) return;
    const id = (form.elements.userId?.value || '').trim();
    if (!id) { notify('사용자 ID를 입력해 주세요.', 'error'); return; }
    if (!window.confirm('정말 삭제하시겠습니까?')) return;
    try {
      const res = await jsonRequest(`/admin/user/${encodeURIComponent(id)}`, { method: 'DELETE' });
      notify(res?.message || '계정 삭제 완료');
    } catch (e) {
      notify(e.message || '삭제 실패', 'error');
    }
  };

  const adminCleanupEnded = async (event) => {
    event.preventDefault();
    try { ensureAuth(); } catch { return; }
    if (!state.user?.isAdmin) { notify('관리자 권한이 필요합니다.', 'error'); return; }
    if (!window.confirm('종료 후 30일 지난 경매를 일괄 삭제합니다. 계속할까요?')) return;
    try {
      const res = await jsonRequest('/admin/auctions/ended', { method: 'DELETE' });
      notify(res?.message || '정리 완료');
      try { await Promise.all([loadAuctions(), loadSellerDashboard()]); } catch {}
    } catch (e) {
      notify(e.message || '정리 실패', 'error');
    }
  };

  socket.on("auction:bid", handleRealtimeBid);
  socket.on("auction:extended", handleRealtimeAuctionExtended);
  socket.on("auction:ended", handleRealtimeAuctionEnded);
  socket.on("watchlist:updated", handleRealtimeWatchlist);

  if (els.signupForm) els.signupForm.addEventListener("submit", submitSignup);
  if (els.loginForm) els.loginForm.addEventListener("submit", submitLogin);
  if (els.logoutBtn) els.logoutBtn.addEventListener("click", submitLogout);
  if (els.passwordForm) els.passwordForm.addEventListener("submit", submitPasswordChange);
  if (els.refreshProfileBtn) {
    els.refreshProfileBtn.addEventListener("click", () => loadProfile(true));
  }
  if (els.nicknameForm) els.nicknameForm.addEventListener("submit", submitNicknameUpdate);
  // Profile field update handlers
  if (els.studentIdForm) {
    els.studentIdForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { ensureAuth(); } catch { return; }
      const v = (els.studentIdInput && els.studentIdInput.value || '').trim();
      if (!v) { notify('\uD559\uBC88\uC744 \uC785\uB825\uD558\uC138\uC694.', 'error'); return; }
      try {
        await jsonRequest('/user/profile/student-id', { method: 'PUT', body: { studentId: v } });
        notify('\uD559\uBC88\uC774 \uBCC0\uACBD\uB418\uC5C8\uC5B4\uC694.');
        await loadProfile(true);
      } catch (err) { notify(err.message || '\uC2E4\uD328\uD588\uC5B4\uC694.', 'error'); }
    });
  }
  if (els.emailForm) {
    els.emailForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { ensureAuth(); } catch { return; }
      const v = (els.emailInput && els.emailInput.value || '').trim();
      if (!v) { notify('\uC774\uBA54\uC77C\uC744 \uC785\uB825\uD558\uC138\uC694.', 'error'); return; }
      try {
        await jsonRequest('/user/profile/email', { method: 'PUT', body: { email: v } });
        notify('\uC774\uBA54\uC77C\uC774 \uBCC0\uACBD\uB418\uC5C8\uC5B4\uC694.');
        await loadProfile(true);
      } catch (err) { notify(err.message || '\uC2E4\uD328\uD588\uC5B4\uC694.', 'error'); }
    });
  }
  if (els.realNameForm) {
    els.realNameForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { ensureAuth(); } catch { return; }
      const v = (els.realNameInput && els.realNameInput.value || '').trim();
      if (!v) { notify('\uC2E4\uBA85\uC744 \uC785\uB825\uD558\uC138\uC694.', 'error'); return; }
      try {
        await jsonRequest('/user/profile/real-name', { method: 'PUT', body: { realName: v } });
        notify('\uC2E4\uBA85\uC774 \uBCC0\uACBD\uB418\uC5B4\uC694.');
        await loadProfile(true);
      } catch (err) { notify(err.message || '\uC2E4\uD328\uD588\uC5B4\uC694.', 'error'); }
    });
  }
  if (els.suggestNicknameBtn)
    els.suggestNicknameBtn.addEventListener("click", requestNicknameSuggestion);
  if (els.settingsForm) els.settingsForm.addEventListener("submit", submitSettings);
  if (els.reloadSettingsBtn) els.reloadSettingsBtn.addEventListener("click", reloadSettings);
  if (els.resetSettingsBtn) els.resetSettingsBtn.addEventListener("click", resetSettings);
  if (els.createAuctionForm) els.createAuctionForm.addEventListener("submit", submitCreateAuction);
  if (els.auctionFilterForm) {
    els.auctionFilterForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const formData = new FormData(event.target);
      const filters = Object.fromEntries(formData.entries());
      filters.page = Number(filters.page) || 1;
      loadAuctions(filters);
    });
  }
  if (els.refreshAuctionsBtn) {
    els.refreshAuctionsBtn.addEventListener("click", () => loadAuctions());
  }
  if (els.auctionsList) {
    els.auctionsList.addEventListener("click", (event) => {
      const detailsBtn = event.target.closest(".details-btn");
      if (detailsBtn) {
        loadAuctionDetails(detailsBtn.dataset.auctionId);
        return;
      }
      const watchBtn = event.target.closest(".watch-btn");
      if (watchBtn) {
        if (watchBtn.disabled) {
          return;
        }
        toggleWatch(watchBtn.dataset.auctionId);
      }
    });
  }
  if (els.watchlistContainer) {
    els.watchlistContainer.addEventListener("click", (event) => {
      const previewBtn = event.target.closest(".attachment-preview");
      const downloadBtn = event.target.closest(".attachment-download");
      if (previewBtn || downloadBtn) {
        return;
      }
      const detailsBtn = event.target.closest(".details-btn");
      const watchBtn = event.target.closest(".watch-btn");
      if (detailsBtn) {
        const auctionId = detailsBtn.dataset.auctionId;
        if (!auctionId) {
          return;
        }
        if (els.auctionDetail) {
          loadAuctionDetails(auctionId);
        } else {
          window.location.href = `/auctions?auctionId=${auctionId}`;
        }
      } else if (watchBtn) {
        if (watchBtn.disabled) {
          return;
        }
        toggleWatch(watchBtn.dataset.auctionId);
      }
    });
  }
  if (els.recentViewedContainer) {
    els.recentViewedContainer.addEventListener("click", (event) => {
      const detailsBtn = event.target.closest('.details-btn');
      if (detailsBtn) {
        const auctionId = detailsBtn.dataset.auctionId;
        if (els.auctionDetail) {
          loadAuctionDetails(auctionId);
        } else {
          window.location.href = `/auctions?auctionId=${auctionId}`;
        }
      }
    });
  }
  if (els.myBidsContainer) {
    els.myBidsContainer.addEventListener("click", (event) => {
      const previewBtn = event.target.closest(".attachment-preview");
      const downloadBtn = event.target.closest(".attachment-download");
      if (previewBtn || downloadBtn) {
        if (previewBtn) {
          handleAttachmentPreviewClick(event);
        } else {
          handleAttachmentDownloadClick(event);
        }
        return;
      }
      const deleteBtn = event.target.closest(".delete-bid-btn");
      if (deleteBtn) {
        deleteMyBid(deleteBtn.dataset.auctionId);
        return;
      }
      const reportBtn = event.target.closest(".report-bid-btn");
      if (reportBtn) {
        try {
          ensureAuth();
        } catch (error) {
          return;
        }
        const auctionId = reportBtn.dataset.auctionId;
        let targetNickname = reportBtn.dataset.targetNickname || "";
        try { targetNickname = decodeURIComponent(targetNickname); } catch {}
        const form = els.reportForm;
        if (!form) {
           notify("신고 폼을 찾을 수 없습니다.", "error");
          return;
        }
        // Open the report form (toggle on)
        if (form.hasAttribute("hidden")) {
          form.removeAttribute("hidden");
        }
        // Prefill fields
        const categorySelect = form.querySelector('select[name="category"]');
        const auctionInput = form.querySelector('input[name="auctionId"]');
        const nicknameInput = form.querySelector('input[name="targetNickname"]');
        if (categorySelect) categorySelect.value = "CONTENT";
        if (auctionInput) auctionInput.value = auctionId || "";
        if (nicknameInput) nicknameInput.value = targetNickname || "";
        // Clear status message
        setReportStatusMessage();
        // Scroll into view for user to complete
        document.getElementById("report-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      const recoBtn = event.target.closest('.recommend-btn');
      if (recoBtn) {
        try { ensureAuth(); } catch { return; }
        const auctionId = recoBtn.dataset.auctionId;
        jsonRequest(`/auction/${auctionId}/like`, { method: 'POST' })
          .then((res) => {
            notify('추천했습니다.');
            // Refresh auctions and my bids to reflect counts
            Promise.all([loadAuctions(), loadMyBids()]).catch(() => {});
          })
           .catch((err) => notify(err.message || '추천할 수 없습니다.', 'error'));
        return;
      }
      //카드 클릭 시 페이지 이동 없이 카드 내 정보만 표시
    });
  }
  // My bids tab handlers
  let myBidsCurrentTab = "ONGOING";
  const setMyBidsActiveTab = (tab) => {
    myBidsCurrentTab = tab;
    if (els.myBidsTabOngoing) {
      els.myBidsTabOngoing.classList.toggle("active", tab === "ONGOING");
    }
    if (els.myBidsTabEnded) {
      els.myBidsTabEnded.classList.toggle("active", tab === "ENDED");
    }
  };
  if (els.myBidsTabOngoing) {
    els.myBidsTabOngoing.addEventListener("click", () => {
      setMyBidsActiveTab("ONGOING");
      loadMyBids("ONGOING");
    });
  }
  if (els.myBidsTabEnded) {
    els.myBidsTabEnded.addEventListener("click", () => {
      setMyBidsActiveTab("ENDED");
      loadMyBids("ENDED");
    });
  }

  // (legacy recommend handler removed to avoid duplicate processing)
  // Global delegate: toggle recommend in My Bids (inline message + live count update)
  document.addEventListener('click', (event) => {
    const btn = event.target.closest('.recommend-toggle');
    if (!btn) return;
    try { ensureAuth(); } catch { return; }
    event.preventDefault();
    event.stopImmediatePropagation();
    const auctionId = btn.dataset.auctionId;
    const currentlyOn = String(btn.dataset.state) === 'on';
    const next = !currentlyOn;
    jsonRequest(`/auction/${auctionId}/recommend`, { method: 'PUT', body: { recommended: next } })
      .then((res) => {
        const recommendedByMe = (res && typeof res.recommendedByMe !== 'undefined') ? !!res.recommendedByMe : next;
        const count = (res && typeof res.recommendCount === 'number') ? res.recommendCount : undefined;
        // Flip button state/label
        btn.dataset.state = recommendedByMe ? 'on' : 'off';
        btn.textContent = recommendedByMe ? '추천 취소' : '추천하기';
        // Inline status message under the button (green)
        let statusEl = btn.parentElement?.querySelector('.recommend-status') || btn.nextElementSibling;
        if (!statusEl || !statusEl.classList || !statusEl.classList.contains('recommend-status')) {
          btn.insertAdjacentHTML('afterend', '<div class="recommend-status" aria-live="polite" hidden></div>');
          statusEl = btn.nextElementSibling;
        }
        if (statusEl) {
          statusEl.textContent = recommendedByMe ? '추천했습니다.' : '추천을 취소했습니다.';
          statusEl.style.color = '#16a34a';
          statusEl.hidden = false;
          setTimeout(() => { try { statusEl.hidden = true; statusEl.textContent = ''; } catch {} }, 2000);
        }
        // Persist per-user local state
        try { const key = state.user ? `eco:recommend:${state.user.id}` : null; if (key) localStorage.setItem(key, recommendedByMe ? '1' : '0'); } catch {}
        // Update counts live in in-memory collections (so badges disappear when 0)
        if (typeof count === 'number') {
          const patch = { recommendationsCount: count };
          const updates = patchAuctionCollections(auctionId, patch);
          if (updates.auctions) renderAuctions();
          if (state.selectedAuction && String(state.selectedAuction.id) === String(auctionId)) {
            state.selectedAuction.recommendationsCount = count;
            renderAuctionDetail();
          }
          if (state.myBids && Array.isArray(state.myBids.items)) {
            let touched = false;
            state.myBids.items = state.myBids.items.map((it) => {
              if (String(it.auctionId) !== String(auctionId)) return it;
              touched = true;
              return { ...it, recommendationsCount: count, recommendedByMe };
            });
            if (touched) renderMyBids();
          }
        } else {
          // Fallback: refresh All list only (avoid My Bids reload to keep label)
          try { loadAuctions(); } catch {}
        }
      })
      .catch((err) => notify(err.message || '추천 처리에 실패했습니다.', 'error'));
  }); if (els.refreshMyBidsBtn) {
    els.refreshMyBidsBtn.addEventListener("click", () => loadMyBids(myBidsCurrentTab));
  }
  if (els.myAuctionsContainer) {
    els.myAuctionsContainer.addEventListener("click", (event) => {
      const previewBtn = event.target.closest(".attachment-preview");
      const downloadBtn = event.target.closest(".attachment-download");
      if (previewBtn || downloadBtn) {
        if (previewBtn) {
          handleAttachmentPreviewClick(event);
        } else {
          handleAttachmentDownloadClick(event);
        }
        return;
      }
      const deleteBtn = event.target.closest(".delete-auction-btn");
      if (deleteBtn) {
        deleteOwnAuction(deleteBtn.dataset.auctionId);
        return;
      }
      const editBtn = event.target.closest(".edit-auction-btn");
      if (editBtn) {
        const id = editBtn.dataset.auctionId;
        openEditModal(id);
        return;
      }
      const detailsBtn = event.target.closest(".details-btn");
      if (detailsBtn) {
        const auctionId = detailsBtn.dataset.auctionId;
        if (els.auctionDetail) {
          loadAuctionDetails(auctionId);
        } else {
          window.location.href = `/auctions?auctionId=${auctionId}`;
        }
      }
    });
  }

  // Capture-phase override to ensure recommend toggle updates label immediately
  // and avoids reloading My Bids which would reset the button text.
  document.addEventListener('click', (event) => {
    const btn = event.target.closest('.recommend-toggle');
    if (!btn) return;
    try { ensureAuth(); } catch { return; }
    event.preventDefault();
    event.stopImmediatePropagation();
    const auctionId = btn.dataset.auctionId;
    const currentlyOn = String(btn.dataset.state) === 'on';
    const next = !currentlyOn;
    jsonRequest(`/auction/${auctionId}/recommend`, { method: 'PUT', body: { recommended: next } })
      .then(() => {
        btn.dataset.state = next ? 'on' : 'off';
        btn.textContent = next ? '추천 취소' : '추천하기';
        notify(next ? '추천되었습니다.' : '추천이 취소되었습니다.');
        try { loadAuctions(); } catch {}
      })
      .catch((err) => notify(err.message || '추천 처리에 실패했습니다.', 'error'));
  }, true);
  if (els.toggleWatchBtn) {
    els.toggleWatchBtn.addEventListener("click", () => {
      const auctionId = els.toggleWatchBtn.dataset.auctionId;
      if (auctionId) toggleWatch(auctionId);
    });
  }
  if (els.bidForm) {
    els.bidForm.addEventListener("submit", submitBid);
  }
  if (els.detailAttachments) {
    els.detailAttachments.addEventListener("click", handleAttachmentPreviewClick);
    els.detailAttachments.addEventListener("click", handleAttachmentDownloadClick);
    els.detailAttachments.addEventListener("click", async (event) => {
      const btn = event.target.closest('.attachment-remove');
      if (!btn) return;
      try { ensureAuth(); } catch { return; }
      const auctionId = btn.dataset.auctionId;
      const attachmentId = btn.dataset.attachmentId;
      if (!auctionId || !attachmentId) return;
      if (!window.confirm('이 첨부를 삭제하시겠습니까? (시작 전 상태에서만 가능)')) return;
      try {
        await jsonRequest(`/auction/${auctionId}/attachments/${attachmentId}`, { method: 'DELETE' });
        notify('첨부가 삭제되었습니다.');
        // Reload details to reflect changes
        await loadAuctionDetails(auctionId);
      } catch (e) {
        notify(e.message || '첨부를 삭제할 수 없습니다.', 'error');
      }
    });
  }
  if (els.editForm) els.editForm.addEventListener("submit", submitEditAuction);
  if (els.closeEditBtn) els.closeEditBtn.addEventListener("click", () => closeEditModal());
  if (els.editBackdrop) els.editBackdrop.addEventListener("click", () => closeEditModal());
  if (els.refreshWatchlistBtn) {
    els.refreshWatchlistBtn.addEventListener("click", loadWatchlist);
  }
  try {
    if (els.refreshWatchlistBtn && !document.getElementById('clear-watchlist')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'clear-watchlist';
      btn.textContent = '\uC804\uCCB4 \uBE44\uC6B0\uAE30';
      els.refreshWatchlistBtn.parentElement?.appendChild(btn);
      btn.addEventListener('click', async () => {
        try { ensureAuth(); } catch { return; }
        try {
          await jsonRequest('/auction/watchlist', { method: 'DELETE' });
          await loadWatchlist();
          await loadAuctions();
          notify('\uAD00\uC2EC \uBAA9\uB85D\uC744 \uBE44\uC6B0\uC600\uC5B4\uC694.');
        } catch (e) {
          notify(e.message || '\uC2E4\uD328\uD588\uC5B4\uC694.', 'error');
        }
      });
    }
  } catch {}
  if (els.refreshWalletHistoryBtn) {
    els.refreshWalletHistoryBtn.addEventListener("click", loadWalletHistory);
  }
  try {
    if (els.refreshWalletHistoryBtn && !document.getElementById('clear-wallet-history')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'clear-wallet-history';
      btn.textContent = '\uB0B4\uC5ED \uC804\uCCB4 \uC0AD\uC81C';
      els.refreshWalletHistoryBtn.parentElement?.appendChild(btn);
      btn.addEventListener('click', async () => {
        try { ensureAuth(); } catch { return; }
        try {
          await jsonRequest('/user/wallet/history', { method: 'DELETE' });
          await loadWalletHistory();
          notify('\uC9C0\uAC11 \uB0B4\uC5ED\uC744 \uC0AD\uC81C\uD588\uC5B4\uC694.');
        } catch (e) {
          notify(e.message || '\uC2E4\uD328\uD588\uC5B4\uC694.', 'error');
        }
      });
    }
  } catch {}
  if (els.refreshMyBidsBtn) {
    els.refreshMyBidsBtn.addEventListener("click", () => loadMyBids(myBidsCurrentTab));
  }
  try {
    if (els.refreshMyBidsBtn && !document.getElementById('clear-my-bids')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'clear-my-bids';
      btn.textContent = '\uC804\uCCB4 \uC0AD\uC81C';
      els.refreshMyBidsBtn.parentElement?.appendChild(btn);
      btn.addEventListener('click', async () => {
        try { ensureAuth(); } catch { return; }
        try {
          const qs = myBidsCurrentTab ? `?status=${encodeURIComponent(myBidsCurrentTab)}` : '';
          await jsonRequest(`/auction/my/bids${qs}`, { method: 'DELETE' });
          await loadMyBids(myBidsCurrentTab);
          await loadAuctions();
          notify('\uB0B4 \uC785\uCC29 \uBAA9\uB85D\uC744 \uC0AD\uC81C\uD588\uC5B4\uC694.');
        } catch (e) {
          notify(e.message || '\uC2E4\uD328\uD588\uC5B4\uC694.', 'error');
        }
      });
    }
  } catch {}
  if (els.refreshReputationBtn) {
    els.refreshReputationBtn.addEventListener("click", loadReputation);
  }
  if (els.refreshSellerBtn) {
    els.refreshSellerBtn.addEventListener("click", loadSellerDashboard);
  }
  if (els.refreshDashboardBtn) {
    els.refreshDashboardBtn.addEventListener("click", () => loadDashboardStats(true));
  }
  if (els.walletChargeForm) {
    els.walletChargeForm.addEventListener("click", handleWalletChargeClick);
  }
  if (els.popularTags) {
    els.popularTags.addEventListener("click", (e) => {
      const tagBtn = e.target.closest(".tag-suggest");
      if (!tagBtn) return;
      const tag = tagBtn.dataset.tag || "";
      const form = els.auctionFilterForm;
      if (!form) return;
      const input = form.querySelector('input[name="tag"]');
      if (input) input.value = tag;
      loadAuctions({ tag });
    });
  }
  // Quick-save settings on change (theme/accent)
  try {
    const settingsForm = document.querySelector('#settings-form');
    const themeSelect = settingsForm && settingsForm.elements && settingsForm.elements.theme;
    const accentInput = settingsForm && settingsForm.elements && settingsForm.elements.accentColor;
    if (themeSelect && !themeSelect.dataset.bound) {
      themeSelect.dataset.bound = '1';
      themeSelect.addEventListener('change', async () => {
        try { ensureAuth(); } catch { return; }
        const theme = themeSelect.value;
        try {
          const s = await jsonRequest('/user/settings/theme', { method: 'PUT', body: { theme } });
          state.settings = s;
          try { applyTheme(s.theme, s.accentColor); } catch {}
          try { showSettingsStatus && showSettingsStatus('settings.message.saved', 'success'); } catch {}
        } catch (e) {
          try { showSettingsStatus && showSettingsStatus('settings.message.error', 'error'); } catch {}
        }
      });
    }
    if (accentInput && !accentInput.dataset.bound) {
      accentInput.dataset.bound = '1';
      accentInput.addEventListener('change', async () => {
        try { ensureAuth(); } catch { return; }
        const accentColor = accentInput.value || '#2563eb';
        try {
          const s = await jsonRequest('/user/settings/accent', { method: 'PUT', body: { accentColor } });
          state.settings = s;
          try { applyTheme(s.theme, s.accentColor); } catch {}
          try { showSettingsStatus && showSettingsStatus('settings.message.saved', 'success'); } catch {}
        } catch (e) {
          try { showSettingsStatus && showSettingsStatus('settings.message.error', 'error'); } catch {}
        }
      });
    }
  } catch {}
  if (els.reportForm) els.reportForm.addEventListener("submit", submitReport);
  if (els.toggleReportFormBtn) {
    els.toggleReportFormBtn.addEventListener("click", () => {
      const form = els.reportForm;
      if (!form) return;
      const isHidden = form.hasAttribute("hidden");
      if (isHidden) {
        form.removeAttribute("hidden");
        form.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        form.setAttribute("hidden", "");
      }
    });
  }
  if (els.reportCurrentAuctionBtn)
    els.reportCurrentAuctionBtn.addEventListener("click", handleReportCurrentAuctionClick);
  if (els.prefillReportBtn)
    els.prefillReportBtn.addEventListener("click", handlePrefillReportClick);
  if (els.adminReportForm) els.adminReportForm.addEventListener("submit", loadAdminReports);
  if (els.resolveReportForm) els.resolveReportForm.addEventListener("submit", submitResolveReport);
  if (els.revealForm) els.revealForm.addEventListener("submit", submitReveal);
  if (els.auditForm) els.auditForm.addEventListener("submit", loadAuditLogs);
  // 관리자 삭제/정리 폼 이벤트 바인딩
  if (els.adminDeleteAuctionForm) {
    els.adminDeleteAuctionForm.addEventListener("submit", adminDeleteAuction);
  }
  if (els.adminDeleteReportForm) {
    els.adminDeleteReportForm.addEventListener("submit", adminDeleteReport);
  }
  if (els.adminDeleteUserForm) {
    els.adminDeleteUserForm.addEventListener("submit", adminDeleteUser);
  }
  if (els.adminCleanupEndedForm) {
    els.adminCleanupEndedForm.addEventListener("submit", adminCleanupEnded);
  }
  if (els.closePreviewBtn) {
    els.closePreviewBtn.addEventListener("click", () => closeAttachmentPreview());
  }
  if (els.previewBackdrop) {
    els.previewBackdrop.addEventListener("click", () => closeAttachmentPreview());
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && els.previewModal && !els.previewModal.hidden) {
      closeAttachmentPreview();
    }
  });

  const currentPage = document.body.dataset.page || "home";

  renderProfile();
  renderWatchlist();
  renderMyBids();
  renderReputation();
  renderSeller();
  renderDashboardChart();
  renderSettings();
  renderAuctionDetail();
  renderWalletHistory();

  if (currentPage === "auctions") {
    loadAuctions();
  }
  if (currentPage === "account") {
    loadWalletHistory();
  }

  const urlParams = new URLSearchParams(window.location.search);
  const initialAuctionId = urlParams.get("auctionId");

  if (currentPage === "auctions" && initialAuctionId) {
    loadAuctionDetails(initialAuctionId);
    urlParams.delete("auctionId");
    const newQuery = urlParams.toString();
    const newUrl = `${window.location.pathname}${newQuery ? `?${newQuery}` : ""}${
      window.location.hash
    }`;
    window.history.replaceState({}, document.title, newUrl);
  } else if (initialAuctionId) {
    urlParams.delete("auctionId");
    const newQuery = urlParams.toString();
    const newUrl = `${window.location.pathname}${newQuery ? `?${newQuery}` : ""}${
      window.location.hash
    }`;
    window.history.replaceState({}, document.title, newUrl);
  }

  loadProfile(false);

  applyTheme(
    state.settings?.theme || SETTINGS_DEFAULTS.theme,
    state.settings?.accentColor || SETTINGS_DEFAULTS.accentColor
  );
  applyLanguage(state.settings?.language || SETTINGS_DEFAULTS.language);
  // Ensure recent-viewed delete buttons are present and kept in sync
  try { if (els.recentViewedContainer) { ensureRecentDeleteButtons(); } } catch {}
  try {
    if (els.recentViewedContainer && typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(() => {
        try { ensureRecentDeleteButtons(); } catch {}
      });
      obs.observe(els.recentViewedContainer, { childList: true, subtree: true });
    }
  } catch {}
})();

// Render recent viewed list on account page
function renderRecentViewed() {
  const container = document.querySelector("#recent-viewed");
  if (!container) return;
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem("recent_viewed_auctions") || "[]");
  } catch {}
  if (!Array.isArray(list) || list.length === 0) {
    container.classList.add("empty");
    container.innerHTML = `<p>최근 본 항목이 없습니다.</p>`;
    return;
  }
  container.classList.remove("empty");
  container.innerHTML = list
    .slice(0, 8)
    .map(
      (item) => `
        <article class="card" data-auction-id="${item.id}">
        <h3>${(item.title || "제목 없음").replace(/</g, "&lt;")}</h3>
          <div class="auction-meta">
             <span>현재가: ${new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW", maximumFractionDigits: 0 }).format(Number(item.currentPrice || 0))}</span>
            <span>마감: ${new Date(item.endAt || Date.now()).toLocaleString("ko-KR")}</span>
          </div>
          <div class="auction-action-buttons">
            <button type="button" class="details-btn" data-auction-id="${item.id}">상세보기</button>
          </div>
        </article>
      `
    )
    .join("");
}
