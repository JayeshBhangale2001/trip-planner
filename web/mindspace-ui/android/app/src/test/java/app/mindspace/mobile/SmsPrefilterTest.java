package app.mindspace.mobile;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class SmsPrefilterTest {

    @Test
    public void dropsOtpAndVerificationMessages() {
        assertFalse(SmsPrefilter.shouldCapture("Your OTP is 123456. Do not share it with anyone."));
        assertFalse(SmsPrefilter.shouldCapture("Your verification code is 482916 for login."));
    }

    @Test
    public void dropsBalanceOnlyAndLimitAlerts() {
        assertFalse(SmsPrefilter.shouldCapture("Account XX1234 available balance is Rs 10,000.00"));
        assertFalse(SmsPrefilter.shouldCapture("Your credit limit is Rs 50,000. Available credit limit Rs 42,000."));
    }

    @Test
    public void keepsTransactionMessagesWithAmounts() {
        assertTrue(SmsPrefilter.shouldCapture("Rs 1,250.00 debited from HDFC account XX9012 to DMART on 21-Dec-26. Avl Bal Rs 5,000"));
        assertTrue(SmsPrefilter.shouldCapture("Paid Rs 300 to Tea Corner via UPI. Ref 123456789012"));
        assertTrue(SmsPrefilter.shouldCapture("\u20B9499.00 spent on your IDFC credit card at BookStore"));
    }

    @Test
    public void keepsUnknownFinancialWordingWithoutGuessing() {
        assertTrue(SmsPrefilter.shouldCapture("A transaction occurred on your card ending 9012. Contact the bank if this was not you."));
    }

    @Test
    public void dropsNonFinancialMessages() {
        assertFalse(SmsPrefilter.shouldCapture("Sale! Shoes at Rs 999 only today at StyleStore."));
        assertFalse(SmsPrefilter.shouldCapture("Win a free voucher! Reply STOP to opt out."));
        assertFalse(SmsPrefilter.shouldCapture(""));
        assertFalse(SmsPrefilter.shouldCapture(null));
    }
}
