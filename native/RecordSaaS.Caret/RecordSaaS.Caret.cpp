#include <windows.h>
#include <uiautomation.h>
#include <wrl.h>

#include <atomic>
#include <cmath>
#include <cstdio>
#include <optional>

using Microsoft::WRL::ComPtr;

namespace {
constexpr DWORD kPollIntervalMs = 50;

class TextChangedHandler final
    : public Microsoft::WRL::RuntimeClass<
          Microsoft::WRL::RuntimeClassFlags<Microsoft::WRL::ClassicCom>,
          IUIAutomationEventHandler> {
 public:
  IFACEMETHODIMP HandleAutomationEvent(IUIAutomationElement*, EVENTID event) override {
    if (event == UIA_Text_TextChangedEventId) edited_.store(true);
    return S_OK;
  }

  bool TakeEdit() { return edited_.exchange(false); }

 private:
  std::atomic<bool> edited_{false};
};

class FocusedTextEvents {
 public:
  explicit FocusedTextEvents(IUIAutomation* automation) : automation_(automation) {}

  ~FocusedTextEvents() { Clear(); }

  bool Watch(IUIAutomationElement* element) {
    if (!element && !element_) return false;
    BOOL same = FALSE;
    if (element && element_ &&
        SUCCEEDED(automation_->CompareElements(element_.Get(), element, &same)) && same) {
      return false;
    }
    Clear();
    if (!element) return true;

    element_ = element;
    auto handler = Microsoft::WRL::Make<TextChangedHandler>();
    if (handler && SUCCEEDED(automation_->AddAutomationEventHandler(
                       UIA_Text_TextChangedEventId, element, TreeScope_Element, nullptr, handler.Get()))) {
      handler_ = handler;
    }
    return true;
  }

  bool TakeEdit() { return handler_ && handler_->TakeEdit(); }

 private:
  void Clear() {
    if (handler_) {
      automation_->RemoveAutomationEventHandler(UIA_Text_TextChangedEventId, element_.Get(), handler_.Get());
    }
    handler_.Reset();
    element_.Reset();
  }

  IUIAutomation* automation_;
  ComPtr<IUIAutomationElement> element_;
  ComPtr<TextChangedHandler> handler_;
};

std::optional<POINT> ReadRangePosition(IUIAutomationTextRange* range) {
  SAFEARRAY* rectangles = nullptr;
  const HRESULT result = range->GetBoundingRectangles(&rectangles);
  if (!rectangles) return std::nullopt;

  std::optional<POINT> position;
  LONG left = 0;
  LONG right = -1;
  double* values = nullptr;
  if (SUCCEEDED(result) && SUCCEEDED(SafeArrayGetLBound(rectangles, 1, &left)) &&
      SUCCEEDED(SafeArrayGetUBound(rectangles, 1, &right)) && right - left == 3 &&
      SUCCEEDED(SafeArrayAccessData(rectangles, reinterpret_cast<void**>(&values)))) {
    const double x = values[0] + values[2] / 2.0;
    const double y = values[1] + values[3] / 2.0;
    if (values[2] >= 0 && values[3] > 0 && std::isfinite(x) && std::isfinite(y) &&
        x >= LONG_MIN && x <= LONG_MAX && y >= LONG_MIN && y <= LONG_MAX) {
      position = POINT{static_cast<LONG>(x), static_cast<LONG>(y)};
    }
    SafeArrayUnaccessData(rectangles);
  }
  SafeArrayDestroy(rectangles);
  return position;
}

std::optional<POINT> ReadUiaPosition(IUIAutomationElement* element) {
  if (!element) return std::nullopt;

  ComPtr<IUIAutomationTextPattern2> extended;
  if (SUCCEEDED(element->GetCurrentPatternAs(UIA_TextPattern2Id, IID_PPV_ARGS(&extended))) && extended) {
    BOOL active = FALSE;
    ComPtr<IUIAutomationTextRange> range;
    if (SUCCEEDED(extended->GetCaretRange(&active, &range)) && active && range) {
      if (auto position = ReadRangePosition(range.Get())) return position;
    }
  }

  ComPtr<IUIAutomationTextPattern> text;
  if (FAILED(element->GetCurrentPatternAs(UIA_TextPatternId, IID_PPV_ARGS(&text))) || !text) return std::nullopt;

  ComPtr<IUIAutomationTextRangeArray> selections;
  int count = 0;
  ComPtr<IUIAutomationTextRange> range;
  int comparison = 1;
  if (FAILED(text->GetSelection(&selections)) || !selections ||
      FAILED(selections->get_Length(&count)) || count != 1 ||
      FAILED(selections->GetElement(0, &range)) || !range ||
      FAILED(range->CompareEndpoints(TextPatternRangeEndpoint_Start, range.Get(), TextPatternRangeEndpoint_End, &comparison)) ||
      comparison != 0) {
    return std::nullopt;
  }
  return ReadRangePosition(range.Get());
}

// Win32 edit controls can report changes as accessibility notifications without exposing a UIA text event.
HWND changedWindow = nullptr;

void CALLBACK OnValueChanged(HWINEVENTHOOK, DWORD, HWND window, LONG object, LONG child, DWORD, DWORD) {
  if (object == OBJID_CLIENT && child == CHILDID_SELF) changedWindow = window;
}

bool IsNativeEdit(HWND window) {
  wchar_t name[128]{};
  GetClassNameW(window, name, ARRAYSIZE(name));
  return _wcsicmp(name, L"Edit") == 0 || _wcsnicmp(name, L"RichEdit", 8) == 0 ||
         _wcsnicmp(name, L"WindowsForms10.EDIT.", 19) == 0;
}

std::optional<POINT> ReadWin32Position(const GUITHREADINFO& gui) {
  if (!gui.hwndCaret || gui.hwndCaret != gui.hwndFocus || !IsNativeEdit(gui.hwndCaret)) return std::nullopt;
  const LONG_PTR style = GetWindowLongPtrW(gui.hwndCaret, GWL_STYLE);
  if ((style & (ES_PASSWORD | ES_READONLY)) != 0 || gui.rcCaret.bottom <= gui.rcCaret.top) return std::nullopt;

  POINT point{gui.rcCaret.left, (gui.rcCaret.top + gui.rcCaret.bottom) / 2};
  const DPI_AWARENESS_CONTEXT windowContext = GetWindowDpiAwarenessContext(gui.hwndCaret);
  const DPI_AWARENESS_CONTEXT oldContext = windowContext ? SetThreadDpiAwarenessContext(windowContext) : nullptr;
  const bool mapped = ClientToScreen(gui.hwndCaret, &point) &&
                      LogicalToPhysicalPointForPerMonitorDPI(gui.hwndCaret, &point);
  if (oldContext) SetThreadDpiAwarenessContext(oldContext);
  if (!mapped) return std::nullopt;
  return point;
}

bool IsSafeFocusedElement(IUIAutomationElement* element) {
  BOOL password = TRUE;
  BOOL focused = FALSE;
  return element && SUCCEEDED(element->get_CurrentIsPassword(&password)) && !password &&
         SUCCEEDED(element->get_CurrentHasKeyboardFocus(&focused)) && focused;
}

void PollCaret(HANDLE parent, IUIAutomation* automation) {
  const HWINEVENTHOOK valueChanges = SetWinEventHook(
      EVENT_OBJECT_VALUECHANGE, EVENT_OBJECT_VALUECHANGE, nullptr, OnValueChanged, 0, 0,
      WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
  FocusedTextEvents edits(automation);
  std::optional<POINT> previous;
  HWND previousFocus = nullptr;

  while (WaitForSingleObject(parent, 0) == WAIT_TIMEOUT) {
    MSG message;
    while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
      DispatchMessageW(&message);
    }
    GUITHREADINFO gui{sizeof(gui)};
    GetGUIThreadInfo(0, &gui);

    ComPtr<IUIAutomationElement> focused;
    if (automation) automation->GetFocusedElement(&focused);
    const bool canReadUia = IsSafeFocusedElement(focused.Get());
    const bool textFocusMoved = edits.Watch(canReadUia ? focused.Get() : nullptr);

    const bool focusMoved = textFocusMoved || gui.hwndFocus != previousFocus;
    const bool nativeEdit = changedWindow && changedWindow == gui.hwndFocus && IsNativeEdit(gui.hwndFocus);
    changedWindow = nullptr;
    auto point = canReadUia ? ReadUiaPosition(focused.Get()) : std::nullopt;
    // A rejected UIA target must not expose a caret through another API.
    if (!point && (!focused || canReadUia)) point = ReadWin32Position(gui);

    if (previous && (!point || focusMoved)) std::puts("{\"available\":false}");
    if (point) {
      const bool activity = edits.TakeEdit() || nativeEdit;
      const bool moved = !previous || focusMoved || point->x != previous->x || point->y != previous->y;
      if (activity || moved) {
        std::printf("{\"x\":%ld,\"y\":%ld,\"activity\":%s}\n", point->x, point->y, activity ? "true" : "false");
      }
    }
    if (std::fflush(stdout) == EOF) break;
    previous = point;
    previousFocus = gui.hwndFocus;
    if (WaitForSingleObject(parent, kPollIntervalMs) != WAIT_TIMEOUT) break;
  }

  if (valueChanges) UnhookWinEvent(valueChanges);
}
}  // namespace

int wmain(int argc, wchar_t** argv) {
  if (argc != 3 || _wcsicmp(argv[1], L"--parent-pid") != 0) return 2;
  const DWORD parentPid = wcstoul(argv[2], nullptr, 10);
  const HANDLE parent = OpenProcess(SYNCHRONIZE, FALSE, parentPid);
  if (!parent) return 2;

  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) {
    CloseHandle(parent);
    return 2;
  }

  ComPtr<IUIAutomation> automation;
  if (FAILED(CoCreateInstance(CLSID_CUIAutomation8, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&automation)))) {
    CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&automation));
  }
  ComPtr<IUIAutomation2> settings;
  if (automation && SUCCEEDED(automation.As(&settings))) {
    settings->put_ConnectionTimeout(200);
    settings->put_TransactionTimeout(400);
  }
  PollCaret(parent, automation.Get());
  settings.Reset();
  automation.Reset();
  CoUninitialize();
  CloseHandle(parent);
  return 0;
}
