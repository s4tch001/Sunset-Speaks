import { useTheme } from '../../context/ThemeProvider.jsx';

// Theme button used in both the topbar and the mobile hamburger panel.
// Matches legacy themeButtonHtml output (moon+Dark / sun+Light).
export default function ThemeToggle({ className = 'theme-btn', style, onAfterToggle }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  return (
    <button
      className={className}
      style={style}
      onClick={() => {
        toggleTheme();
        if (onAfterToggle) onAfterToggle();
      }}
    >
      <i className={'fa-solid ' + (isDark ? 'fa-sun' : 'fa-moon')} aria-hidden="true"></i>
      <span>{isDark ? 'Light' : 'Dark'}</span>
    </button>
  );
}
