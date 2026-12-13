/** 账号登录表单与其他认证方式的入口。 */
import {
  ApiOutlined,
  LoginOutlined,
  UserAddOutlined
} from "@ant-design/icons";
import {
  Button,
  Form,
  Input,
  Typography
} from "antd";
import {
  Link
} from "react-router";
import type {
  ReactElement
} from "react";

import type {
  ILoginFormHook
} from "../hooks/use-login-form-hook";

interface ILoginFormProps {
  viewModel: ILoginFormHook;
}

/**
 * 渲染账号登录、提交反馈及相关认证链接。
 * @param props 登录表单的属性。
 * @param props.viewModel 登录表单状态和提交方法。
 * @returns 登录表单及认证导航。
 */
export function LoginForm({
  viewModel
}: ILoginFormProps): ReactElement {
  return (
    <div className="auth-card">
      <Form
        form={viewModel.form}
        layout="vertical"
        onFinish={viewModel.onSubmit}
        requiredMark={false}
        size="large">
        <Form.Item
          label="账号"
          name="username"
          rules={[
            {
              message: "请输入登录账号",
              required: true
            }
          ]}>
          <Input
            autoComplete="username"
            placeholder="请输入账号" />
        </Form.Item>

        <Form.Item
          label="密码"
          name="password"
          rules={[
            {
              message: "请输入登录密码",
              required: true
            }
          ]}>
          <Input.Password
            autoComplete="current-password"
            placeholder="请输入密码" />
        </Form.Item>

        <Button
          block
          htmlType="submit"
          icon={<LoginOutlined />}
          loading={viewModel.loading}
          type="primary">
          登录
        </Button>
      </Form>

      {viewModel.authResult?.token && (
        <div className="auth-success">
          <Typography.Text strong>
            {viewModel.displayName}
          </Typography.Text>

          <Typography.Text type="secondary">
            已登录，token 已保存到本地。
          </Typography.Text>
        </div>
      )}

      <nav
        aria-label="其他认证方式"
        className="auth-alternate-actions">
        <Link
          className="auth-secondary-link"
          to="/external-access">
          <ApiOutlined aria-hidden="true" />
          <span>外部接入</span>
        </Link>

        <Link
          className="auth-secondary-link"
          to="/register">
          <UserAddOutlined aria-hidden="true" />
          <span>创建新账号</span>
        </Link>
      </nav>
    </div>
  );
}
