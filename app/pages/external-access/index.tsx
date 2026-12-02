import {
  ApiOutlined,
  ArrowLeftOutlined
} from "@ant-design/icons";
import {
  App,
  Button,
  Form,
  Input,
  Select,
  Skeleton,
  Typography
} from "antd";
import type {
  ReactElement
} from "react";
import {
  useEffect,
  useRef,
  useState
} from "react";
import {
  Link,
  redirect,
  useNavigate
} from "react-router";

import {
  dataExternalLogin
} from "~/api";
import {
  apiClient
} from "~/request";
import {
  AuthShell
} from "~/components/auth/AuthShell";
import {
  getSession,
  saveSession
} from "~/utils";

interface IExternalProviders {
  demo: boolean;
  ["user_center"]: boolean;
}

interface IExternalAccessFormValues {
  provider: "demo" | "user-center";
  token: string;
}

function meta(): Array<{ title: string }> {
  return [
    {
      title: "外部接入 - Flow Talk"
    }
  ];
}

function clientLoader(): Response | null {
  return getSession()?.token ? redirect("/") : null;
}

clientLoader.hydrate = true as const;

export default function ExternalAccessRoute(): ReactElement {
  const {
    message
  } = App.useApp();

  const navigate = useNavigate();

  const [
    loading,
    setLoading
  ] = useState(false);

  const [
    providers,
    setProviders
  ] = useState<IExternalProviders | null>(null);

  const [
    providerLoadFailed,
    setProviderLoadFailed
  ] = useState(false);

  const submittingRef = useRef(false);

  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    let current = true;

    // 由服务器控制可用的身份提供方，发布环境关闭 Demo 后同步隐藏表单。
    apiClient.get<IExternalProviders>("/api/auth/providers").
        then(result => {
          if (current) {
            setProviders(result);
          }
        }).catch(() => {
          if (current) {
            setProviderLoadFailed(true);
          }
        });

    return () => {
      current = false;
      mountedRef.current = false;
    };
  }, []);

  async function handleSubmit(values: IExternalAccessFormValues): Promise<void> {
    if (submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    setLoading(true);

    try {
      const session = await dataExternalLogin({
        access_token: values.token.trim(),
        provider: values.provider
      });

      if (!mountedRef.current) {
        return;
      }

      saveSession(session);
      message.success("外部身份登录成功");
      await navigate("/", {
        replace: true
      });
    } catch {

      // 请求层负责显示接口错误，保留输入方便重试。
    } finally {
      submittingRef.current = false;

      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }

  const availableProviders = [];

  if (providers?.user_center) {
    availableProviders.push({
      label: "用户中心",
      value: "user-center"
    });
  }

  if (providers?.demo) {
    availableProviders.push({
      label: "Demo（测试）",
      value: "demo"
    });
  }

  return (
    <AuthShell
      description="输入所选身份提供方签发的令牌，换取 Flow Talk 登录会话。"
      eyebrow="EXTERNAL ACCESS"
      title="外部接入">
      <div className="auth-card">
        {!providers && !providerLoadFailed && (
          <Skeleton
            active
            paragraph={{
              rows: 2
            }}
            title={false} />
        )}

        {providerLoadFailed && <Typography.Text type="danger">无法读取身份提供方，请刷新页面重试。</Typography.Text>}
        {providers && availableProviders.length === 0 && <Typography.Text>当前环境未启用外部登录。</Typography.Text>}

        {availableProviders.length > 0 && (
          <Form<IExternalAccessFormValues>
            disabled={loading}
            initialValues={{
              provider: availableProviders[0].value
            }}
            layout="vertical"
            onFinish={handleSubmit}
            requiredMark={false}
            size="large">
            <Form.Item
              label="身份提供方"
              name="provider">
              <Select options={availableProviders} />
            </Form.Item>

            <Form.Item
              label="外部身份令牌"
              name="token"
              rules={[
                {
                  message: "请输入外部身份令牌",
                  required: true,
                  whitespace: true
                }
              ]}>
              <Input.Password
                autoComplete="off"
                placeholder="输入外部身份令牌"
                spellCheck={false} />
            </Form.Item>

            <Button
              block
              htmlType="submit"
              icon={<ApiOutlined />}
              loading={loading}
              type="primary">
            使用外部身份登录
            </Button>
          </Form>
        )}

        <div className="auth-form-separator">
          <span>本地账号</span>
        </div>

        <Link
          className="auth-secondary-link"
          to="/login">
          <ArrowLeftOutlined />
          <span>返回账号登录</span>
        </Link>
      </div>
    </AuthShell>
  );
}

export {
  clientLoader,
  meta
};

export { RouteHydrateFallback as HydrateFallback } from "~/components/RouteHydrateFallback";
