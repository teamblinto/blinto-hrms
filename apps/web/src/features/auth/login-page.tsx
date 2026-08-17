import { type FormEvent, useId, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';

import logoWhite from '@/assets/icons/logo-blinto-white.svg';
import { ROUTES } from '@/app/navigation';
import { Select } from '@/components/ui/input';
import type { Role } from '@/data/types';

import { useSession } from './session-context';

const ROLE_OPTIONS = [
  { label: 'Employee — Imran Hossain', value: 'employee' },
  { label: 'HR — Nothing Man', value: 'hr' },
  { label: 'Admin — Fazle Rabbi', value: 'admin' },
];

export function LoginPage(): React.JSX.Element {
  const { signIn, user } = useSession();
  const navigate = useNavigate();
  const emailId = useId();
  const passwordId = useId();
  const roleId = useId();
  const [role, setRole] = useState<Role>('employee');

  if (user) {
    return <Navigate to={ROUTES.dashboard} replace />;
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    signIn(role);
    void navigate(ROUTES.dashboard, { replace: true });
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[565px_1fr]">
      <section className="flex flex-col bg-brand-700 px-8 py-14 text-white lg:px-[59px]">
        <img src={logoWhite} alt="Blinto" width={239} height={57} className="h-10 w-auto lg:h-14" />

        <div className="my-auto max-w-[468px] py-12">
          <h1 className="font-display text-4xl leading-[1.3] font-bold sm:text-5xl lg:text-[56px]">
            HR Management Platform
          </h1>
          <p className="mt-3 text-base leading-[1.5] font-medium lg:text-lg">
            Manage all employees, payrolls, and other human resource operations.
          </p>
        </div>
      </section>

      <section className="flex items-center justify-center px-6 py-14 lg:px-[61px]">
        <div className="w-full max-w-[753px]">
          <h2 className="font-display text-4xl leading-[1.3] font-bold text-brand-800 sm:text-5xl lg:text-[64px]">
            Welcome to Blinto
          </h2>

          <form onSubmit={onSubmit} className="mt-12 flex flex-col gap-10 lg:mt-20">
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-3">
                <label
                  htmlFor={emailId}
                  className="font-display text-[22px] font-bold text-brand-800"
                >
                  Email
                </label>
                <input
                  id={emailId}
                  type="email"
                  name="email"
                  autoComplete="email"
                  defaultValue="imran.hossain@blinto.co"
                  className="h-[61px] w-full rounded-md border-2 border-brand-100 bg-white px-4 text-lg text-ink-800 shadow-field focus:border-brand-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-3">
                <label
                  htmlFor={passwordId}
                  className="font-display text-[22px] font-bold text-brand-800"
                >
                  Password
                </label>
                <input
                  id={passwordId}
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  defaultValue="blinto-demo"
                  className="h-[61px] w-full rounded-md border-2 border-brand-100 bg-white px-4 text-lg text-ink-800 shadow-field focus:border-brand-500 focus:outline-none"
                />
              </div>

              {/*
                Not part of the Figma frame: the design ships Employee, HR and
                Admin variants of every screen, so the demo needs a way to pick
                which role the session should render.
              */}
              <div className="mt-4 flex flex-col gap-3">
                <label
                  htmlFor={roleId}
                  className="font-display text-[22px] font-bold text-brand-800"
                >
                  Sign in as
                </label>
                <Select
                  id={roleId}
                  options={ROLE_OPTIONS}
                  value={role}
                  onChange={(event) => setRole(event.target.value as Role)}
                  className="h-[61px] border-2 border-brand-100 text-lg shadow-field"
                />
              </div>
            </div>

            <button
              type="submit"
              className="self-start rounded-lg bg-brand-500 px-8 py-4 font-display text-[28px] font-bold text-white transition-colors hover:bg-brand-600"
            >
              Login
            </button>
          </form>

          <a
            href="#forgot-password"
            className="mt-12 inline-block text-[22px] leading-[1.4] text-brand-600 hover:underline lg:mt-20"
          >
            Forgot Password?
          </a>
        </div>
      </section>
    </div>
  );
}
