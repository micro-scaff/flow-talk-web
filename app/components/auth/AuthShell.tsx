/** 登录、注册与外部接入页面共用的认证布局。 */
import {
  MoonOutlined,
  SunOutlined
} from "@ant-design/icons";
import {
  Button,
  Typography
} from "antd";
import type {
  ReactElement,
  ReactNode
} from "react";
import {
  useEffect
} from "react";

import {
  useThemeHook
} from "~/hooks/use-theme-hook";

import {
  ChatPreview
} from "./ChatPreview";

interface IAuthShellProps {
  children: ReactNode;
  eyebrow: string;
  description?: string;
  title: string;
}

/**
 * 渲染品牌预览、主题切换和当前认证表单，并同步移动端可见视口。
 * @param props 当前认证页面的属性。
 * @param props.children 当前页面的表单及辅助操作。
 * @param props.description 页面标题下的说明，省略时使用账号登录的说明。
 * @param props.eyebrow 桌面品牌区展示的认证类型标签。
 * @param props.title 当前认证页面的标题。
 * @returns 认证页面布局。
 */
export function AuthShell({
  children,
  description = "进入你的流言现场，听听大家正在说什么。",
  eyebrow,
  title
}: IAuthShellProps): ReactElement {
  const {
    isDark,
    toggleTheme
  } = useThemeHook();

  useEffect(() => {
    const root = document.documentElement;

    let viewportSyncFrame: number | null = null;

    document.body.dataset.authRoute = "true";
    root.dataset.authRoute = "true";

    const syncAuthViewport = (): void => {
      viewportSyncFrame = null;

      const {
        visualViewport
      } = window;

      const viewportWidth = Math.floor(visualViewport?.width || window.innerWidth);

      const layoutViewportHeight = Math.floor(window.innerHeight);

      const visibleViewportHeight = Math.floor(visualViewport?.height || layoutViewportHeight);

      const viewportTop = Math.floor(visualViewport?.offsetTop || 0);

      const viewportLeft = Math.floor(visualViewport?.offsetLeft || 0);

      const keyboardInset = Math.max(0, layoutViewportHeight - visibleViewportHeight - viewportTop);

      root.style.setProperty("--auth-viewport-width", `${viewportWidth}px`);
      root.style.setProperty("--auth-viewport-height", `${layoutViewportHeight}px`);
      root.style.setProperty("--auth-visible-viewport-height", `${visibleViewportHeight}px`);
      root.style.setProperty("--auth-viewport-left", `${viewportLeft}px`);
      root.style.setProperty("--auth-keyboard-inset", `${keyboardInset}px`);
    };

    const scheduleAuthViewportSync = (): void => {
      if (viewportSyncFrame !== null) {
        return;
      }

      viewportSyncFrame = window.requestAnimationFrame(syncAuthViewport);
    };

    syncAuthViewport();
    window.visualViewport?.addEventListener("resize", scheduleAuthViewportSync);
    window.visualViewport?.addEventListener("scroll", scheduleAuthViewportSync);
    window.addEventListener("resize", scheduleAuthViewportSync);

    return () => {
      if (viewportSyncFrame !== null) {
        window.cancelAnimationFrame(viewportSyncFrame);
      }

      window.visualViewport?.removeEventListener("resize", scheduleAuthViewportSync);
      window.visualViewport?.removeEventListener("scroll", scheduleAuthViewportSync);
      window.removeEventListener("resize", scheduleAuthViewportSync);
      root.style.removeProperty("--auth-viewport-width");
      root.style.removeProperty("--auth-viewport-height");
      root.style.removeProperty("--auth-visible-viewport-height");
      root.style.removeProperty("--auth-viewport-left");
      root.style.removeProperty("--auth-keyboard-inset");
      delete document.body.dataset.authRoute;
      delete root.dataset.authRoute;
    };
  }, []);

  return (
    <main className="auth-page">
      <section
        className="auth-brand-plane"
        aria-label="Flow Talk 流言预览">
        <header className="auth-brand-header">
          <div
            className="auth-wordmark"
            aria-label="Flow Talk">
            <span className="brand-mark">F</span>
            <span>Flow Talk</span>
          </div>
        </header>

        <div className="brand-panel">
          <div className="brand-copy-block">
            <Typography.Text className="auth-eyebrow">
              {eyebrow}
            </Typography.Text>

            <Typography.Text className="brand-title">
              Flow Talk
            </Typography.Text>

            <Typography.Paragraph className="brand-copy">
              让每句流言，沿人群自然流动。
            </Typography.Paragraph>
          </div>

          <ChatPreview />
        </div>

        <footer className="auth-brand-footer">
          <span>实时流言</span>
          <span>在线耳语</span>
          <span>消息回声</span>
        </footer>
      </section>

      <section
        className="auth-access-panel"
        aria-label="Flow Talk 账号认证">
        <div className="auth-topbar">
          <div className="auth-wordmark auth-mobile-wordmark">
            <span
              aria-hidden="true"
              className="brand-mark">
              F
            </span>

            <span>Flow Talk</span>
          </div>

          <Button
            aria-label={isDark ? "切换到白天模式" : "切换到黑夜模式"}
            className="theme-toggle"
            icon={isDark ? <SunOutlined /> : <MoonOutlined />}
            onClick={toggleTheme}
            shape="circle" />
        </div>

        <div className="auth-card-zone">
          <div className="auth-form-heading">
            <Typography.Title
              className="form-title"
              level={1}>
              {title}
            </Typography.Title>

            <Typography.Text className="form-support">
              {description}
            </Typography.Text>
          </div>

          {children}
        </div>
      </section>
    </main>
  );
}
