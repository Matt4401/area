<script setup lang="ts">
import { registerRequest } from '@area/contracts';
import { AreaButton, AreaTextField } from '@area/ui';
import { useMutation } from '@tanstack/vue-query';
import { computed, nextTick, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { api, ApiError, unwrap } from '../../api/client';
import { useLocale } from '../../i18n';
import GoogleSignIn from '../../components/GoogleSignIn.vue';
import AuthLayout from '../../layouts/AuthLayout.vue';

type Field = 'username' | 'email' | 'password';
const FIELDS: readonly Field[] = ['username', 'email', 'password'];

const { t } = useI18n();
const lang = useLocale();
const router = useRouter();

const form = reactive({ username: '', email: '', password: '' });
/** Fields to mark, with the key of their message. */
const invalid = ref<Partial<Record<Field, 'invalid' | 'taken'>>>({});
const errorOf = (field: Field) => {
  const reason = invalid.value[field];
  return reason ? t(`auth.fields.${field}.${reason}`) : undefined;
};

const body = computed(() => ({
  ...form,
  locale: lang(),
}));

const register = useMutation({
  mutationFn: () => unwrap(api.POST('/api/auth/register', { body: body.value })),
  onSuccess: () => router.push({ name: 'register-sent', state: { email: form.email.trim() } }),
  onError: (error) => {
    if (!(error instanceof ApiError)) return;
    if (error.code === 'username_taken') show({ username: 'taken' });
    else if (error.code === 'validation_failed') {
      const fields = (error.problem?.errors ?? []).map((e) => e.path.split('.')[0]);
      show(Object.fromEntries(FIELDS.filter((f) => fields.includes(f)).map((f) => [f, 'invalid'])));
    }
  },
});

const formError = computed(() => {
  const error = register.error.value;
  if (!error || Object.keys(invalid.value).length) return undefined;
  return error instanceof ApiError && error.code === 'too_many_requests'
    ? t('auth.errors.tooMany')
    : t('auth.errors.generic');
});

/** Marks the fields and moves focus to the first one, so it is announced. */
async function show(fields: Partial<Record<Field, 'invalid' | 'taken'>>) {
  invalid.value = fields;
  const first = FIELDS.find((f) => fields[f]);
  await nextTick();
  if (first) document.getElementById(`register-${first}`)?.focus();
}

function submit() {
  register.reset();
  const parsed = registerRequest.safeParse(body.value);
  if (parsed.success) {
    invalid.value = {};
    register.mutate();
    return;
  }
  const fields = parsed.error.issues.map((issue) => issue.path[0]);
  void show(
    Object.fromEntries(FIELDS.filter((f) => fields.includes(f)).map((f) => [f, 'invalid'])),
  );
}
</script>

<template>
  <AuthLayout :title="t('auth.register.title')">
    <p
      v-if="formError"
      role="alert"
      class="rounded-medium bg-error-container px-4 py-3 text-body-medium text-on-error-container"
    >
      {{ formError }}
    </p>
    <GoogleSignIn />
    <form class="flex flex-col gap-4" novalidate @submit.prevent="submit">
      <AreaTextField
        id="register-username"
        v-model="form.username"
        required
        autocomplete="username"
        :label="t('auth.fields.username.label')"
        :supporting-text="t('auth.fields.username.help')"
        :error="errorOf('username')"
      />
      <AreaTextField
        id="register-email"
        v-model="form.email"
        type="email"
        required
        autocomplete="email"
        :label="t('auth.fields.email.label')"
        :error="errorOf('email')"
      />
      <AreaTextField
        id="register-password"
        v-model="form.password"
        type="password"
        required
        autocomplete="new-password"
        :label="t('auth.fields.password.label')"
        :supporting-text="t('auth.fields.password.help')"
        :error="errorOf('password')"
      />
      <div class="flex flex-wrap-reverse items-center justify-between gap-2">
        <RouterLink
          :to="{ name: 'login' }"
          class="state-layer inline-flex h-10 items-center rounded-full px-3 text-label-large text-primary"
        >
          {{ t('auth.register.toLogin') }}
        </RouterLink>
        <AreaButton type="submit" :disabled="register.isPending.value">
          {{ t('auth.register.submit') }}
        </AreaButton>
      </div>
    </form>
  </AuthLayout>
</template>
