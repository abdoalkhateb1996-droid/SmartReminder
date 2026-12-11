import {Bell, Check, Copy, Download, Plus, Trash2} from 'lucide-react';
import {type FormEvent, useEffect, useRef, useState} from 'react';
import {ANDROID_SOURCE_FILES, type AndroidSourceFile} from './data/androidSource';

interface Reminder {
  id: number;
  title: string;
  time: string;
  alarmDayLabel?: 'today' | 'tomorrow';
}

interface ActiveNotification {
  alarmId: number;
  title: string;
  body?: string;
}

type AppLanguage = 'en' | 'ar';

const COPY_STRINGS: Record<
  AppLanguage,
  {
    appTitle: string;
    addReminder: string;
    enableNotifications: string;
    reminderTitleLabel: string;
    reminderTitlePlaceholder: string;
    timeLabel: string;
    timeHint: string;
    save: string;
    cancel: string;
    deleteLabel: string;
    emptyTitle: string;
    emptySubtitle: string;
    titleError: string;
    timeError: string;
    switchLangLabel: string;
    scheduledToday: string;
    scheduledTomorrow: string;
    notificationTitlePrefix: string;
    notificationBody: string;
  }
> = {
  en: {
    appTitle: 'Smart Reminder',
    addReminder: 'Add Reminder',
    enableNotifications: 'Enable Notifications',
    reminderTitleLabel: 'Reminder title',
    reminderTitlePlaceholder: 'e.g. Call Dr. Ahmad or اجتماع الفريق',
    timeLabel: 'Time',
    timeHint: 'HH:MM',
    save: 'Save',
    cancel: 'Cancel',
    deleteLabel: 'Delete',
    emptyTitle: 'No reminders yet',
    emptySubtitle: 'Tap + to add a reminder',
    titleError: 'Please enter a reminder title',
    timeError: 'Use HH:MM format (e.g. 09:00)',
    switchLangLabel: 'العربية',
    scheduledToday: 'Today',
    scheduledTomorrow: 'Tomorrow',
    notificationTitlePrefix: 'Reminder: ',
    notificationBody: "It's time for your reminder",
  },
  ar: {
    appTitle: 'التذكير الذكي',
    addReminder: 'إضافة تذكير',
    enableNotifications: 'تفعيل الإشعارات',
    reminderTitleLabel: 'عنوان التذكير',
    reminderTitlePlaceholder: 'مثال: اجتماع الفريق أو Call Mom',
    timeLabel: 'الوقت',
    timeHint: 'HH:MM',
    save: 'حفظ',
    cancel: 'إلغاء',
    deleteLabel: 'حذف',
    emptyTitle: 'لا توجد تذكيرات بعد',
    emptySubtitle: 'اضغط + لإضافة تذكير جديد',
    titleError: 'يرجى إدخال عنوان التذكير',
    timeError: 'أدخل الوقت بصيغة HH:MM (مثل 09:00)',
    switchLangLabel: 'English',
    scheduledToday: 'اليوم',
    scheduledTomorrow: 'غداً',
    notificationTitlePrefix: 'تذكير: ',
    notificationBody: 'حان وقت التذكير',
  },
};

const INITIAL_REMINDERS: Reminder[] = [
  {id: 1, title: 'Morning standup meeting', time: '09:00'},
  {id: 2, title: 'مراجعة الخطة اليومية', time: '13:30'},
  {id: 3, title: 'Evening walk', time: '18:00'},
];

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function computeReminderHashCode(reminder: Pick<Reminder, 'id' | 'title' | 'time'>): number {
  const key = `${reminder.id}:${reminder.title}:${reminder.time}`;
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return hash;
}

function getNextAlarmSchedule(time: string): {
  delayMs: number;
  dayLabel: 'today' | 'tomorrow';
} {
  const [hourStr, minuteStr] = time.split(':');
  const hour = Number.parseInt(hourStr, 10);
  const minute = Number.parseInt(minuteStr, 10);

  const now = new Date();
  const target = new Date(now);
  target.setHours(hour, minute, 0, 0);

  let dayLabel: 'today' | 'tomorrow' = 'today';
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
    dayLabel = 'tomorrow';
  }

  return {
    delayMs: target.getTime() - now.getTime(),
    dayLabel,
  };
}

export default function App() {
  const [reminders, setReminders] = useState<Reminder[]>(INITIAL_REMINDERS);
  const nextIdRef = useRef<number>(4);
  const alarmTimersRef = useRef<Map<number, number>>(new Map());

  const [language, setLanguage] = useState<AppLanguage>('en');
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return window.Notification.permission === 'granted';
    }
    return false;
  });
  const [denialCount, setDenialCount] = useState<number>(0);
  const [permissionDialogOpen, setPermissionDialogOpen] = useState<boolean>(false);
  const [settingsSheetOpen, setSettingsSheetOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeNotification, setActiveNotification] = useState<ActiveNotification | null>(null);

  const [isDialogOpen, setIsDialogOpen] = useState<boolean>(false);
  const [titleInput, setTitleInput] = useState<string>('');
  const [timeInput, setTimeInput] = useState<string>('');
  const [titleError, setTitleError] = useState<boolean>(false);
  const [timeError, setTimeError] = useState<boolean>(false);

  const [activeFileId, setActiveFileId] = useState<AndroidSourceFile['id']>('main');
  const [mobileView, setMobileView] = useState<'preview' | 'code'>('preview');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimeoutRef = useRef<number | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);
  const titleFieldRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timersMap = alarmTimersRef.current;
    return () => {
      timersMap.forEach((timerId) => window.clearTimeout(timerId));
      timersMap.clear();
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      if (toastTimeoutRef.current !== null) {
        window.clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isDialogOpen) {
      titleFieldRef.current?.focus();
    }
  }, [isDialogOpen]);

  const strings = COPY_STRINGS[language];
  const activeFile =
    ANDROID_SOURCE_FILES.find((file) => file.id === activeFileId) ?? ANDROID_SOURCE_FILES[0];

  const showToast = (message: string) => {
    setToastMessage(message);
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    toastTimeoutRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2200);
  };

  const handleEnableNotifications = async () => {
    if (denialCount >= 2) {
      setSettingsSheetOpen(true);
      return;
    }

    showToast('Notification permission requested');

    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      window.Notification.permission === 'default'
    ) {
      try {
        const result = await window.Notification.requestPermission();
        if (result === 'granted') {
          setNotificationsEnabled(true);
          setDenialCount(0);
          showToast('Granted');
          return;
        }
      } catch {
        // Fall through to in-frame Android permission dialog
      }
    }

    setPermissionDialogOpen(true);
  };

  const handleGrantSimulatedPermission = () => {
    setPermissionDialogOpen(false);
    setSettingsSheetOpen(false);
    setNotificationsEnabled(true);
    setDenialCount(0);
    showToast('Granted');
  };

  const handleDenySimulatedPermission = () => {
    setPermissionDialogOpen(false);
    setDenialCount((prev) => prev + 1);
    showToast('Denied');
  };

  const handleTestNotification = () => {
    showToast('Test button clicked');
    const title = 'Test Notification';
    const body = 'If you see this, notifications work!';

    setActiveNotification({
      alarmId: 9001,
      title,
      body,
    });

    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      window.Notification.permission === 'granted'
    ) {
      new window.Notification(title, {
        body,
        tag: '9001',
      });
    }
  };

  const scheduleBrowserAlarm = (reminder: Reminder, delayMs: number) => {
    const alarmId = computeReminderHashCode(reminder);
    const maxTimeoutMs = 2_147_483_647;
    if (delayMs > maxTimeoutMs) return;

    const timerId = window.setTimeout(() => {
      alarmTimersRef.current.delete(reminder.id);
      setActiveNotification({
        alarmId,
        title: `${strings.notificationTitlePrefix}${reminder.title}`,
        body: strings.notificationBody,
      });

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        new window.Notification(`${strings.notificationTitlePrefix}${reminder.title}`, {
          body: strings.notificationBody,
          tag: String(alarmId),
        });
      }
    }, delayMs);

    alarmTimersRef.current.set(reminder.id, timerId);
  };

  const openAddDialog = () => {
    setTitleInput('');
    setTimeInput('');
    setTitleError(false);
    setTimeError(false);
    setIsDialogOpen(true);
  };

  const closeAddDialog = () => {
    setIsDialogOpen(false);
    setTitleError(false);
    setTimeError(false);
  };

  const handleSaveReminder = (event: FormEvent) => {
    event.preventDefault();
    const trimmedTitle = titleInput.trim();
    const trimmedTime = timeInput.trim();

    const validTitle = trimmedTitle.length > 0;
    const validTime = TIME_PATTERN.test(trimmedTime);

    setTitleError(!validTitle);
    setTimeError(!validTime);

    if (!validTitle || !validTime) {
      return;
    }

    const {delayMs, dayLabel} = getNextAlarmSchedule(trimmedTime);

    const newReminder: Reminder = {
      id: nextIdRef.current++,
      title: trimmedTitle,
      time: trimmedTime,
      alarmDayLabel: dayLabel,
    };

    setReminders((prev) => [...prev, newReminder]);
    scheduleBrowserAlarm(newReminder, delayMs);
    closeAddDialog();
    showToast(`Alarm scheduled for: ${trimmedTime}`);
  };

  const handleDeleteReminder = (id: number) => {
    const existingTimer = alarmTimersRef.current.get(id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      alarmTimersRef.current.delete(id);
    }
    setReminders((prev) => prev.filter((item) => item.id !== id));
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedId(activeFile.id);
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = window.setTimeout(() => {
        setCopiedId(null);
      }, 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const handleDownloadKotlin = () => {
    const mainFile = ANDROID_SOURCE_FILES[0];
    const blob = new Blob([mainFile.content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'MainActivity.kt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSelectSourceTab = (id: AndroidSourceFile['id']) => {
    setActiveFileId(id);
    setMobileView('code');
  };

  const codeLines = activeFile.content.split('\n');

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Smart Reminder
          </a>

          <nav
            aria-label="Android source files"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <button
              type="button"
              onClick={() => handleSelectSourceTab('main')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeFileId === 'main' ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              MainActivity
            </button>
            <button
              type="button"
              onClick={() => handleSelectSourceTab('receiver')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeFileId === 'receiver' ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              Receiver
            </button>
            <button
              type="button"
              onClick={() => handleSelectSourceTab('scheduler')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeFileId === 'scheduler' ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              Scheduler
            </button>
            <button
              type="button"
              onClick={() => handleSelectSourceTab('manifest')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeFileId === 'manifest' ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              Manifest
            </button>
            <button
              type="button"
              onClick={() => handleSelectSourceTab('strings-en')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeFileId === 'strings-en' || activeFileId === 'strings-ar'
                  ? 'text-slate-900 underline underline-offset-4'
                  : ''
              }`}
            >
              Strings
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleDownloadKotlin}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-[#3B5BDB] hover:bg-[#324EC4] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB]"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Download .kt</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile View Switcher */}
      <div className="lg:hidden max-w-6xl w-full mx-auto px-4 pt-4">
        <div
          role="tablist"
          aria-label="Workspace view"
          className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'preview'}
            onClick={() => setMobileView('preview')}
            className={`min-h-[44px] px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              mobileView === 'preview'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Android Preview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'code'}
            onClick={() => setMobileView('code')}
            className={`min-h-[44px] px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              mobileView === 'code'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Kotlin Source
          </button>
        </div>
      </div>

      {/* Main Content Workspace */}
      <main
        id="top"
        className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch"
      >
        {/* Left: Interactive Material 3 Smart Reminder Android Screen */}
        <section
          aria-label="Interactive Smart Reminder app preview"
          className={`lg:col-span-5 flex flex-col items-center justify-center ${
            mobileView === 'preview' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div
            dir={language === 'ar' ? 'rtl' : 'ltr'}
            lang={language}
            className="relative w-full max-w-[380px] h-[640px] lg:h-[660px] bg-[#F7F8FA] border border-slate-200 rounded-[36px] shadow-sm flex flex-col overflow-hidden"
          >
            {/* Simulated Android Notification Shade Banner when an alarm fires */}
            {activeNotification && (
              <button
                type="button"
                onClick={() => setActiveNotification(null)}
                className="mx-3 mt-3 p-3.5 rounded-2xl bg-slate-900 text-white text-start shadow-lg flex items-start gap-3 transition-transform active:scale-[0.98] cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-[#3B5BDB] flex items-center justify-center shrink-0 mt-0.5">
                  <Bell className="w-4 h-4 text-white" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white truncate">
                    {activeNotification.title}
                  </p>
                  <p className="text-xs text-slate-300 mt-0.5">
                    {activeNotification.body ?? strings.notificationBody}
                  </p>
                </div>
              </button>
            )}

            {/* Material 3 TopAppBar */}
            <div className="px-5 pt-5 pb-3 flex items-center justify-between gap-3 bg-[#F7F8FA]">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900 truncate">
                {strings.appTitle}
              </h1>

              <button
                type="button"
                onClick={() => setLanguage((prev) => (prev === 'en' ? 'ar' : 'en'))}
                className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-200/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB]"
              >
                {strings.switchLangLabel}
              </button>
            </div>

            {/* Small Test Notification button at top of main screen */}
            <div className="px-4 pb-2 flex items-center">
              <button
                type="button"
                onClick={handleTestNotification}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB]"
              >
                Test Notification
              </button>
            </div>

            {/* Enable Notifications button when POST_NOTIFICATIONS is not granted */}
            {!notificationsEnabled && (
              <div className="px-4 pb-2">
                <button
                  type="button"
                  onClick={handleEnableNotifications}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#E8EDFF] hover:bg-[#DCE4FF] text-[#2B44B8] text-sm font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB]"
                >
                  {strings.enableNotifications}
                </button>
              </div>
            )}

            {/* In-Memory Reminder List */}
            <div className="flex-1 overflow-y-auto px-4 pt-2 pb-24">
              {reminders.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6">
                  <p className="text-base font-medium text-slate-900">
                    {strings.emptyTitle}
                  </p>
                  <p className="text-sm text-slate-500 mt-1">
                    {strings.emptySubtitle}
                  </p>
                </div>
              ) : (
                <ul className="space-y-3" aria-label={strings.appTitle}>
                  {reminders.map((reminder) => (
                    <li
                      key={reminder.id}
                      className="bg-white rounded-2xl border border-slate-200/80 shadow-xs ps-4 pe-2 py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <p
                          dir="auto"
                          className="text-[15px] font-medium text-slate-900 leading-snug break-words"
                        >
                          {reminder.title}
                        </p>
                        <div className="flex items-center gap-1.5 text-sm text-slate-500">
                          <span dir="ltr" className="tabular-nums">
                            {reminder.time}
                          </span>
                          {reminder.alarmDayLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-xs text-slate-500">
                                {reminder.alarmDayLabel === 'today'
                                  ? strings.scheduledToday
                                  : strings.scheduledTomorrow}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteReminder(reminder.id)}
                        aria-label={`${strings.deleteLabel} ${reminder.title}`}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB]"
                      >
                        <Trash2 className="w-[18px] h-[18px]" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Floating Action Button "+" at bottom right (bottom-end in RTL) */}
            <button
              type="button"
              onClick={openAddDialog}
              aria-label={strings.addReminder}
              className="absolute bottom-5 end-5 w-14 h-14 rounded-2xl bg-[#3B5BDB] hover:bg-[#324EC4] active:scale-[0.96] text-white shadow-md flex items-center justify-center transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB]"
            >
              <Plus className="w-6 h-6" aria-hidden="true" />
            </button>

            {/* Material 3 Add Reminder Dialog */}
            {isDialogOpen && (
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="add-reminder-dialog-title"
                className="absolute inset-0 z-20 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-5"
              >
                <form
                  onSubmit={handleSaveReminder}
                  noValidate
                  className="w-full max-w-[332px] bg-white rounded-[28px] shadow-xl border border-slate-200/80 p-6"
                >
                  <h2
                    id="add-reminder-dialog-title"
                    className="text-lg font-semibold text-slate-900"
                  >
                    {strings.addReminder}
                  </h2>

                  <div className="mt-4 space-y-4">
                    <div>
                      <label
                        htmlFor="reminder-title-input"
                        className="block text-xs font-medium text-slate-600 mb-1.5"
                      >
                        {strings.reminderTitleLabel}
                      </label>
                      <input
                        ref={titleFieldRef}
                        id="reminder-title-input"
                        type="text"
                        dir="auto"
                        value={titleInput}
                        onChange={(e) => {
                          setTitleInput(e.target.value);
                          if (titleError) setTitleError(false);
                        }}
                        placeholder={strings.reminderTitlePlaceholder}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm text-slate-900 placeholder:text-slate-400 focus:outline-2 focus:outline-offset-0 ${
                          titleError
                            ? 'border-rose-500 focus:outline-rose-500'
                            : 'border-slate-300 focus:outline-[#3B5BDB]'
                        }`}
                      />
                      {titleError && (
                        <p className="mt-1.5 text-xs text-rose-600">
                          {strings.titleError}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="reminder-time-input"
                        className="block text-xs font-medium text-slate-600 mb-1.5"
                      >
                        {strings.timeLabel}
                      </label>
                      <input
                        id="reminder-time-input"
                        type="text"
                        dir="ltr"
                        inputMode="numeric"
                        value={timeInput}
                        onChange={(e) => {
                          setTimeInput(e.target.value);
                          if (timeError) setTimeError(false);
                        }}
                        placeholder={strings.timeHint}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:outline-2 focus:outline-offset-0 ${
                          timeError
                            ? 'border-rose-500 focus:outline-rose-500'
                            : 'border-slate-300 focus:outline-[#3B5BDB]'
                        }`}
                      />
                      {timeError && (
                        <p className="mt-1.5 text-xs text-rose-600">
                          {strings.timeError}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-6 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeAddDialog}
                      className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {strings.cancel}
                    </button>
                    <button
                      type="submit"
                      className="min-h-[44px] px-5 py-2 rounded-xl bg-[#3B5BDB] hover:bg-[#324EC4] text-white text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {strings.save}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Simulated Android 13+ POST_NOTIFICATIONS Permission Dialog */}
            {permissionDialogOpen && (
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="permission-dialog-title"
                className="absolute inset-0 z-30 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-5"
              >
                <div className="w-full max-w-[320px] bg-white rounded-[28px] shadow-xl border border-slate-200/80 p-6 text-center">
                  <div className="w-10 h-10 rounded-full bg-[#E8EDFF] text-[#3B5BDB] flex items-center justify-center mx-auto">
                    <Bell className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h2
                    id="permission-dialog-title"
                    className="mt-3 text-base font-semibold text-slate-900"
                  >
                    Allow {strings.appTitle} to send you notifications?
                  </h2>
                  <div className="mt-5 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={handleGrantSimulatedPermission}
                      className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#3B5BDB] hover:bg-[#324EC4] text-white text-sm font-medium transition-colors cursor-pointer"
                    >
                      Allow
                    </button>
                    <button
                      type="button"
                      onClick={handleDenySimulatedPermission}
                      className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition-colors cursor-pointer"
                    >
                      Don&apos;t allow
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Simulated App Notification Settings when permanently denied */}
            {settingsSheetOpen && (
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="settings-dialog-title"
                className="absolute inset-0 z-30 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-5"
              >
                <div className="w-full max-w-[328px] bg-white rounded-[28px] shadow-xl border border-slate-200/80 p-6">
                  <h2
                    id="settings-dialog-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    App notification settings
                  </h2>
                  <p className="mt-1.5 text-xs text-slate-500">
                    Notification permission was permanently denied. Enable notifications for {strings.appTitle} in Settings.
                  </p>
                  <div className="mt-5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setSettingsSheetOpen(false)}
                      className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      {strings.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={handleGrantSimulatedPermission}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#3B5BDB] hover:bg-[#324EC4] text-white text-sm font-medium transition-colors cursor-pointer"
                    >
                      Allow notifications
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Android Toast Preview */}
            {toastMessage && (
              <div
                role="status"
                aria-live="polite"
                className="pointer-events-none absolute bottom-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-slate-900/90 text-white text-xs font-medium shadow-md whitespace-nowrap"
              >
                {toastMessage}
              </div>
            )}
          </div>
        </section>

        {/* Right: Kotlin & Jetpack Compose Source Code Panel */}
        <section
          aria-label="Kotlin and Jetpack Compose source code"
          className={`lg:col-span-7 flex flex-col bg-white border border-slate-200 rounded-2xl overflow-hidden lg:h-[660px] ${
            mobileView === 'code' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="px-5 pt-4 pb-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Android Compose Project
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Kotlin · Jetpack Compose · AlarmManager · BroadcastReceiver · English &amp; Arabic
              </p>
            </div>

            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB]"
            >
              {copiedId === activeFile.id ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy Code</span>
                </>
              )}
            </button>
          </div>

          {/* File Selector Tabs */}
          <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
            {ANDROID_SOURCE_FILES.map((file) => {
              const isSelected = file.id === activeFile.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setActiveFileId(file.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {file.label}
                </button>
              );
            })}
          </div>

          {/* File Path */}
          <div className="px-5 py-2 border-b border-slate-100 text-xs font-mono text-slate-500 truncate">
            {activeFile.path}
          </div>

          {/* Code Listing */}
          <div className="flex-1 overflow-auto p-4 sm:p-5 bg-white font-mono text-[13px] leading-6 text-slate-800">
            <table className="w-full border-collapse">
              <tbody>
                {codeLines.map((line, index) => (
                  <tr key={`${activeFile.id}-${index}`}>
                    <td className="pr-4 text-right select-none text-slate-400 tabular-nums align-top w-8">
                      {index + 1}
                    </td>
                    <td className="whitespace-pre text-slate-800">{line || ' '}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
