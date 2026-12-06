<script setup lang="ts">
import { ref } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();

// The seeded demo accounts exist in development only: a production build neither pre-fills them nor lists them
const isDev = import.meta.env.DEV;
const email = ref(isDev ? 'admin@nusa.erp' : '');
const password = ref(isDev ? 'Admin123!' : '');
const showPassword = ref(false);
const isLoading = ref(false);
const errorMessage = ref<string | null>(null);

async function handleLogin() {
  if (!email.value || !password.value) {
    errorMessage.value = 'Enter your email and password.';
    return;
  }

  isLoading.value = true;
  errorMessage.value = null;

  try {
    const result = await authStore.login(email.value.trim(), password.value);
    if (result.success) {
      const redirectPath = (route.query.redirect as string) || '/';
      router.push(redirectPath);
    } else {
      errorMessage.value = result.message || 'Login failed. Check your email and password.';
    }
  } catch (err: any) {
    errorMessage.value = err.message || 'A system error occurred while signing in.';
  } finally {
    isLoading.value = false;
  }
}

function fillCredentials(fillEmail: string, fillPass: string) {
  email.value = fillEmail;
  password.value = fillPass;
  errorMessage.value = null;
}
</script>

<template>
  <div class="login-canvas d-flex align-center justify-center pa-4">
    <div class="login-container">
      <!-- Brand & Security Header -->
      <div class="text-center mb-6">
        <div class="login-brand-icon mx-auto mb-3 d-flex align-center justify-center">
          <v-icon icon="mdi-shield-lock-outline" size="28" color="#FFFFFF" />
        </div>
        <h1 class="login-title mb-1">Nusa ERP</h1>
        <p class="login-subtitle mb-0">Integrated business operations for Indonesian companies</p>
      </div>

      <!-- Login Card -->
      <div class="login-card pa-6 pa-sm-8">
        <h2 class="form-heading mb-1">Sign in to your workspace</h2>
        <p class="form-subheading mb-5">Use your company account to continue</p>

        <!-- Error Alert -->
        <v-alert
          v-if="errorMessage"
          type="error"
          variant="tonal"
          density="comfortable"
          class="mb-4 text-caption rounded-lg"
          closable
          @click:close="errorMessage = null"
        >
          {{ errorMessage }}
        </v-alert>

        <!-- Form -->
        <form @submit.prevent="handleLogin">
          <!-- Email Field -->
          <div class="form-group mb-4">
            <label for="login-email" class="form-label mb-1">Work email</label>
            <div class="input-wrapper d-flex align-center">
              <v-icon icon="mdi-email-outline" size="18" class="input-icon ml-3 text-muted" />
              <input
                id="login-email"
                v-model="email"
                type="email"
                required
                autocomplete="email"
                placeholder="name@company.co.id"
                class="field-input px-3 py-2 flex-grow-1"
                :disabled="isLoading"
              />
            </div>
          </div>

          <!-- Password Field -->
          <div class="form-group mb-5">
            <label for="login-password" class="form-label mb-1">Password</label>
            <div class="input-wrapper d-flex align-center">
              <v-icon icon="mdi-lock-outline" size="18" class="input-icon ml-3 text-muted" />
              <input
                id="login-password"
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                required
                autocomplete="current-password"
                placeholder="Enter your password"
                class="field-input px-3 py-2 flex-grow-1"
                :disabled="isLoading"
              />
              <button
                type="button"
                class="btn-toggle-eye mr-2 px-2 py-1 text-muted cursor-pointer"
                aria-label="Show or hide password"
                @click="showPassword = !showPassword"
              >
                <v-icon :icon="showPassword ? 'mdi-eye-off-outline' : 'mdi-eye-outline'" size="18" />
              </button>
            </div>
          </div>

          <!-- Submit Button -->
          <button
            type="submit"
            class="btn-submit w-100 py-3 d-flex align-center justify-center font-weight-semibold cursor-pointer"
            :disabled="isLoading"
          >
            <v-progress-circular
              v-if="isLoading"
              indeterminate
              size="20"
              width="2"
              color="#FFFFFF"
              class="mr-2"
            />
            <span>{{ isLoading ? 'Signing in…' : 'Sign in' }}</span>
          </button>
        </form>

        <!-- Demo Accounts Helper -->
        <div v-if="isDev" class="demo-helpers mt-6 pt-5 border-t">
          <p class="text-caption text-muted mb-2 font-weight-medium">Demo accounts (development only):</p>
          <div class="d-flex flex-column ga-2">
            <button
              type="button"
              class="btn-demo-account pa-2 d-flex align-center justify-space-between text-start cursor-pointer"
              @click="fillCredentials('admin@nusa.erp', 'Admin123!')"
            >
              <div>
                <div class="font-weight-semibold text-caption text-primary">System Administrator</div>
                <div class="text-caption text-muted">admin@nusa.erp (all companies)</div>
              </div>
              <span class="btn-demo-badge">Use account</span>
            </button>

            <button
              type="button"
              class="btn-demo-account pa-2 d-flex align-center justify-space-between text-start cursor-pointer"
              @click="fillCredentials('staff@nusa.erp', 'Staff123!')"
            >
              <div>
                <div class="font-weight-semibold text-caption text-primary">Operations Staff</div>
                <div class="text-caption text-muted">staff@nusa.erp (Jakarta branch)</div>
              </div>
              <span class="btn-demo-badge">Use account</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Footer Info -->
      <div class="text-center mt-4">
        <p class="text-caption text-muted mb-0">
          Nusa ERP Core Security &bull; Multi-Tenant Isolated &bull; Encrypted HttpOnly Session
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.login-canvas {
  width: 100vw;
  min-height: 100vh;
  background-color: var(--erp-background);
  box-sizing: border-box;
}

.login-container {
  width: 100%;
  max-width: 440px;
}

.login-brand-icon {
  width: 52px;
  height: 52px;
  background-color: var(--erp-action);
  border-radius: var(--erp-radius-lg);
  box-shadow: 0 4px 12px rgba(121, 168, 139, 0.3);
}

.login-title {
  font-size: 24px;
  font-weight: 700;
  color: var(--erp-text-primary);
  letter-spacing: -0.02em;
}

.login-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.login-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  box-shadow: 0 10px 30px rgba(14, 27, 51, 0.05);
}

.form-heading {
  font-size: 18px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.form-subheading {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.form-label {
  display: block;
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-primary);
}

.input-wrapper {
  background-color: var(--erp-background);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  transition: all 0.2s ease;
}

.input-wrapper:focus-within {
  border-color: var(--erp-primary);
  box-shadow: 0 0 0 2px rgba(121, 168, 139, 0.2);
  background-color: var(--erp-surface);
}

.field-input {
  border: none;
  background: transparent;
  outline: none;
  font-size: 14px;
  color: var(--erp-text-primary);
  width: 100%;
}

.field-input::placeholder {
  color: var(--erp-text-muted);
}

.btn-toggle-eye {
  background: transparent;
  border: none;
}

.btn-submit {
  background-color: var(--erp-action);
  color: #FFFFFF;
  border: none;
  border-radius: var(--erp-radius-md);
  font-size: 14px;
  transition: background-color 0.2s ease, transform 0.1s ease;
}

.btn-submit:hover:not(:disabled) {
  background-color: var(--erp-action);
}

.btn-submit:active:not(:disabled) {
  transform: scale(0.99);
}

.btn-submit:disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.btn-demo-account {
  background-color: var(--erp-surface-raised);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  transition: all 0.15s ease;
}

.btn-demo-account:hover {
  background-color: var(--erp-primary-soft);
  border-color: var(--erp-primary);
}

.btn-demo-badge {
  font-size: 11px;
  font-weight: 600;
  background-color: var(--erp-surface);
  color: var(--erp-link);
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid var(--erp-border);
}

.border-t {
  border-top: 1px solid var(--erp-border);
}
</style>
