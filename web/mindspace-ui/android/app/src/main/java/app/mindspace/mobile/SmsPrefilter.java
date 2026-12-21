package app.mindspace.mobile;

import java.util.regex.Pattern;

/**
 * On-device bounded financial prefilter. Pure logic (no Android types) so it
 * is unit-testable on the JVM. Messages dropped here never leave the phone:
 * OTP/verification messages and balance-only or credit-limit alerts are
 * discarded, non-financial messages are discarded, and anything with a
 * transaction movement or an amount in a financial context is kept for the
 * server parser (which never guesses an amount).
 */
final class SmsPrefilter {

    private static final Pattern AMOUNT = Pattern.compile("(\u20B9|Rs\\.?|INR)\\s*[\\d,]+");

    private SmsPrefilter() {
    }

    static boolean shouldCapture(String body) {
        if (body == null || body.trim().isEmpty()) return false;
        String lower = body.toLowerCase(java.util.Locale.ROOT);
        if (isOtp(lower)) return false;
        boolean strongMovement = containsAny(lower,
            "debited", "credited", "debit of", "credit of", "spent", "paid", "payment",
            "purchase", "withdrawn", "withdrawal", "deposited", "transferred", "transfer of",
            "transaction", "sent to", "received from");
        if (isBalanceOnly(lower) && !strongMovement) return false;
        if (strongMovement) return true;
        boolean financialContext = containsAny(lower,
            "account", "a/c", "card", "upi", "bank", "balance", "debited", "credited");
        return financialContext && AMOUNT.matcher(body).find();
    }

    static boolean isOtp(String lower) {
        return containsAny(lower,
            "otp", "one-time password", "one time password", "verification code",
            "verify your", "your code is", "code for verification");
    }

    static boolean isBalanceOnly(String lower) {
        return containsAny(lower,
            "available balance", "avl bal", "balance is", "credit limit", "available credit limit");
    }

    private static boolean containsAny(String text, String... needles) {
        for (String needle : needles) {
            if (text.contains(needle)) return true;
        }
        return false;
    }
}
