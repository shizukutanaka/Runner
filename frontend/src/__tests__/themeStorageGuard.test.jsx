import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider, useThemeMode } from '../ThemeContext';
import { useTheme } from '@mui/material/styles';

const jsonKeyCases = [
  ['themeColors', { primary: '#0065FF', secondary: '#8F73FF' }],
  [
    'layoutSettings',
    {
      sidebarWidth: 280,
      headerHeight: 64,
      footerHeight: 72,
      containerPadding: 24,
      maxWidth: '1200px',
      spacing: 'normal'
    }
  ],
  [
    'accessibilitySettings',
    {
      fontSize: 'medium',
      highContrast: false,
      reduceAnimations: false,
      focusVisible: true,
      screenReader: false,
      keyboardNavigation: true
    }
  ],
  [
    'fontSettings',
    {
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: 16,
      lineHeight: 1.5,
      letterSpacing: 0,
      fontWeight: 'normal'
    }
  ],
  [
    'zoomSettings',
    {
      zoomLevel: 100,
      minZoom: 50,
      maxZoom: 200,
      step: 10,
      rememberZoom: true
    }
  ],
  [
    'autoDarkModeSettings',
    {
      enabled: false,
      schedule: {
        start: '22:00',
        end: '06:00'
      },
      locationBased: false,
      systemPreference: true
    }
  ],
  [
    'notificationBadgeSettings',
    {
      enabled: true,
      position: 'top-right',
      showCount: true,
      maxCount: 99,
      animate: true,
      colors: {
        background: '#f44336',
        text: '#ffffff'
      }
    }
  ],
  [
    'helpSettings',
    {
      showTooltips: true,
      showTutorials: true,
      showHints: true,
      helpPosition: 'bottom-right',
      autoShow: false,
      language: 'ja'
    }
  ],
  [
    'languageSettings',
    {
      currentLanguage: 'ja',
      fallbackLanguage: 'en',
      autoDetect: true,
      savePreference: true,
      rtlSupport: false
    }
  ]
];

function Probe() {
  const theme = useThemeMode();
  return <div data-testid="probe">{`${theme.mode}:${theme.colors.primary}`}</div>;
}

function MuiThemeProbe() {
  const muiTheme = useTheme();
  return <div data-testid="mui-theme-probe">{`${muiTheme.palette.mode}:${muiTheme.palette.secondary.main}`}</div>;
}

function renderProvider() {
  return render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>
  );
}

function mockStoredValues(values) {
  localStorage.getItem.mockImplementation((key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null
  );
}

describe('ThemeProvider の保存値ガード', () => {
  beforeEach(() => {
    localStorage.getItem.mockReset();
    localStorage.setItem.mockReset();
    localStorage.removeItem.mockReset();
    localStorage.clear.mockReset();
  });

  it.each(jsonKeyCases)('%s が壊れたJSONでも既定値で初期化し、壊れた値を上書きする', (key, expected) => {
    mockStoredValues({ [key]: '{broken json' });

    renderProvider();

    expect(screen.getByTestId('probe')).toHaveTextContent('light:#0065FF');
    const write = localStorage.setItem.mock.calls.find(([writtenKey]) => writtenKey === key);
    expect(write).toBeDefined();
    expect(JSON.parse(write[1])).toEqual(expected);
  });

  it('themeMode が不正な値でも light で初期化し、壊れた値を上書きする', () => {
    mockStoredValues({ themeMode: 'bogus' });

    renderProvider();

    expect(screen.getByTestId('probe')).toHaveTextContent('light:#0065FF');
    expect(localStorage.setItem).toHaveBeenCalledWith('themeMode', 'light');
  });

  it('正常な保存値 themeMode dark でもテーマを構築できる', () => {
    mockStoredValues({ themeMode: 'dark' });

    render(
      <ThemeProvider>
        <MuiThemeProbe />
      </ThemeProvider>
    );

    expect(screen.getByTestId('mui-theme-probe').textContent).toMatch(/^dark:#[0-9A-Fa-f]{6}$/);
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it('localStorage の読み取り自体に失敗しても既定値で初期化する', () => {
    localStorage.getItem.mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });

    renderProvider();

    expect(screen.getByTestId('probe')).toHaveTextContent('light:#0065FF');
  });

  it('正常な保存値は従来どおり読み込む', () => {
    mockStoredValues({
      themeMode: 'light',
      themeColors: JSON.stringify({ primary: '#123456', secondary: '#abcdef' })
    });

    renderProvider();

    expect(screen.getByTestId('probe')).toHaveTextContent('light:#123456');
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it('初期化時の修復保存に失敗しても表示を続ける', () => {
    mockStoredValues({ themeColors: '{broken json' });
    localStorage.setItem.mockImplementation(() => {
      throw new DOMException('quota exceeded', 'QuotaExceededError');
    });

    renderProvider();

    expect(screen.getByTestId('probe')).toHaveTextContent('light:#0065FF');
  });

  it('設定保存が使えるときは従来どおりJSONで保存する', () => {
    function Writer() {
      const theme = useThemeMode();
      return <button onClick={() => theme.updateColors({ primary: '#654321', secondary: '#abcdef' })}>save</button>;
    }
    mockStoredValues({});

    render(
      <ThemeProvider>
        <Writer />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByRole('button'));

    expect(localStorage.setItem).toHaveBeenCalledWith(
      'themeColors',
      JSON.stringify({ primary: '#654321', secondary: '#abcdef' })
    );
  });

  it('設定の保存に失敗しても画面状態は更新される', () => {
    function Writer() {
      const theme = useThemeMode();
      return (
        <button onClick={() => theme.updateColors({ primary: '#654321', secondary: '#abcdef' })}>
          {`save:${theme.colors.primary}`}
        </button>
      );
    }
    mockStoredValues({});
    localStorage.setItem.mockImplementation(() => {
      throw new DOMException('quota exceeded', 'QuotaExceededError');
    });

    render(
      <ThemeProvider>
        <Writer />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByRole('button'));

    expect(screen.getByRole('button')).toHaveTextContent('save:#654321');
  });
});
