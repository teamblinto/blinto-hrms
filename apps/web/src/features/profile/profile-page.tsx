import { zodResolver } from '@hookform/resolvers/zod';
import {
  PASSWORD_RULE,
  PASSWORD_RULE_MESSAGE,
  type SessionUser,
  type UpdateProfileRequest,
} from '@repo/types';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Avatar } from '@/design/avatar';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Field, Input } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { PageHead } from '@/design/page-head';
import { useToast } from '@/design/toast-context';
import { googleOn, useAuth, useSession } from '@/features/auth';
import { ApiError, apiRequest } from '@/lib/api-client';
import { useToday } from '@/lib/clock';
import { useDomainMutation } from '@/lib/query-keys';

import { MyInformationCard } from '@/features/onboarding';
import { TYPE_LABEL, trialNote } from '@/features/people';

const profileSchema = z.object({
  fullName: z.string().trim().min(1, MESSAGES.required),
  nickname: z.string(),
});

const passwordSchema = z
  .object({
    cur: z.string().min(1, MESSAGES.required),
    n1: z.string().min(1, MESSAGES.required).regex(PASSWORD_RULE, PASSWORD_RULE_MESSAGE),
    n2: z.string().min(1, MESSAGES.required),
  })
  .refine((v) => v.n1 === v.n2, { path: ['n2'], message: 'Passwords do not match.' });

/** Profile (screens.js:100-107) with D6 and D8: name, nickname and photo; email is read-only. */
export default function ProfilePage(): React.JSX.Element {
  const { user } = useSession();

  return (
    <>
      <PageHead title="Profile" />
      <div className="stack" style={{ maxWidth: 760 }}>
        <ProfileCard key={user.id} user={user} />
        <MyInformationCard />
        {/* People sign in with Google; only an account that uses a password can change one. */}
        {user.hasPassword && (user.isSystemAccount || !googleOn()) ? <PasswordCard /> : null}
      </div>
    </>
  );
}

function ProfileCard({ user }: { user: SessionUser }): React.JSX.Element {
  const toast = useToast();
  const today = useToday();
  const file = useRef<HTMLInputElement>(null);
  const save = useDomainMutation('people', (body: UpdateProfileRequest) =>
    apiRequest<SessionUser>('/me', { method: 'PATCH', body }),
  );
  const photo = useDomainMutation('people', (picked: File) => {
    const body = new FormData();
    body.append('file', picked);
    return apiRequest<SessionUser>('/me/avatar', { method: 'PUT', body });
  });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: { fullName: user.legalName, nickname: user.nickname ?? '' },
  });
  const note = trialNote(user, today);

  return (
    <Card title="Profile information">
      <form
        className="body form"
        noValidate
        onSubmit={(e) => {
          void handleSubmit(async (v) => {
            try {
              await save.mutateAsync({
                fullName: v.fullName.trim(),
                nickname: v.nickname.trim() || null,
              });
              toast('Profile saved');
            } catch (cause) {
              const message = cause instanceof ApiError ? cause.fieldError('fullName') : undefined;
              if (message) setError('fullName', { message }, { shouldFocus: true });
              else toast(cause instanceof Error ? cause.message : String(cause));
            }
          })(e);
        }}
      >
        <div className="full who">
          <Avatar person={user} size="lg" />
          <span>
            <Button
              cls="sm"
              icon="camera"
              disabled={photo.isPending}
              onClick={() => file.current?.click()}
            >
              Change photo
            </Button>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg"
              hidden
              aria-label="Change photo"
              onChange={(e) => {
                const picked = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (!picked) return;
                photo.mutate(picked, {
                  onError: (cause) => {
                    toast(cause.message);
                  },
                });
              }}
            />
            <div className="help" style={{ marginTop: 6 }}>
              Min 400 x 400 px, PNG or JPEG.
            </div>
          </span>
        </div>
        <Field label="Full name" error={errors.fullName?.message}>
          <Input required {...register('fullName')} />
        </Field>
        <Field label="Nickname" optional>
          <Input maxLength={40} placeholder="What colleagues call you" {...register('nickname')} />
        </Field>
        <Field label="Email" help="Managed by HR.">
          <Input type="email" value={user.email} readOnly />
        </Field>
        <Field label="Role" help="Managed by HR.">
          <Input value={user.jobTitle ?? ''} readOnly />
        </Field>
        <Field label="Department" help="Managed by HR.">
          <Input value={user.departmentName ?? ''} readOnly />
        </Field>
        {user.role === 'OWNER' ? null : (
          <Field label="Employment type" help={`${note ? `${note} ` : ''}Managed by HR and Admin.`}>
            <Input value={TYPE_LABEL[user.employmentType]} readOnly />
          </Field>
        )}
        <div className="full actions-row">
          <Button cls="pri" type="submit" disabled={isSubmitting}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordCard(): React.JSX.Element {
  const { changePassword } = useAuth();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof passwordSchema>>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { cur: '', n1: '', n2: '' },
  });

  return (
    <Card title="Change password">
      <form
        className="body form"
        noValidate
        onSubmit={(e) => {
          void handleSubmit(async ({ cur, n1 }) => {
            try {
              await changePassword(cur, n1);
              reset();
              toast('Password updated');
            } catch (cause) {
              if (cause instanceof ApiError && cause.code === 'INVALID_CURRENT_PASSWORD') {
                setError(
                  'cur',
                  { message: 'Current password is incorrect.' },
                  { shouldFocus: true },
                );
              } else {
                const message =
                  cause instanceof ApiError
                    ? (cause.fieldError('newPassword') ?? cause.message)
                    : String(cause);
                setError('n1', { message }, { shouldFocus: true });
              }
            }
          })(e);
        }}
      >
        <Field label="Current password" full error={errors.cur?.message}>
          <Input type="password" required autoComplete="current-password" {...register('cur')} />
        </Field>
        <Field
          label="New password"
          error={errors.n1?.message}
          help="At least 12 characters, 1 uppercase letter and 1 number."
        >
          <Input type="password" required autoComplete="new-password" {...register('n1')} />
        </Field>
        <Field label="Confirm new password" error={errors.n2?.message}>
          <Input type="password" required autoComplete="new-password" {...register('n2')} />
        </Field>
        <div className="full actions-row">
          <Button cls="pri" type="submit" disabled={isSubmitting}>
            Update password
          </Button>
        </div>
      </form>
    </Card>
  );
}
