# Auth Redesign Checklist (`design/auth-premium`)

Track visual parity, responsiveness, and states across **Dark (Midnight Aurora `#050810`)** and **Light (Crystal Aurora `#F5F7FA`)**, **Desktop (`1440×900`)** and **Mobile (`360–390px`)**.

## 1. Sign In (`/` & `/login`)
- [ ] Default / idle state (dark & light, desktop & mobile)
- [ ] Loading / submitting state (`Authenticating...`)
- [ ] Validation & server error banner state (friendly message, no raw errors)
- [ ] Disabled submit / retry state
- [ ] Demo account chips (dev/test only via `!import.meta.env.PROD`, hidden in prod build)

## 2. Create Account (`/?tab=register` & `/register`)
- [ ] Default / idle state (dark & light, desktop & mobile)
- [ ] Password strength meter & validation errors
- [ ] Loading / provisioning state
- [ ] Server error banner state

## 3. Forgot Password (`/forgot-password`)
- [ ] Step 1 of 3 progress indicator (`AuthProgressSteps`)
- [ ] Default / email validation error state
- [ ] Loading (`Sending code...`) & rate-limit error banner state

## 4. OTP Verification (`/verify-otp`)
- [ ] Step 2 of 3 progress indicator
- [ ] 6-box numeric OTP input + paste + auto-submit
- [ ] Invalid / expired / locked (0 tries left) error states + resend cooldown

## 5. New Password (`/reset-password`)
- [ ] Step 3 of 3 progress indicator
- [ ] Password rules checklist & strength meter
- [ ] Loading / expired-token error state
- [ ] Authentication / reset success state (`Your password has been updated`)

## 6. Access Denied (`/access-denied`) & Not Found (`*`)
- [ ] Access Denied (`403`) dark & light, desktop & mobile
- [ ] Not Found (`404`) dark & light, desktop & mobile
