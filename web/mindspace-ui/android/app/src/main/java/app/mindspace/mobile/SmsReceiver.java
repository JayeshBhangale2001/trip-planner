package app.mindspace.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import java.util.LinkedHashMap;
import java.util.Map;

/** Live SMS capture: joins multipart parts, prefilters on-device, enqueues survivors. */
public class SmsReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        if (!SmsOutbox.isEnabled(context)) return;
        SmsMessage[] messages = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (messages == null || messages.length == 0) return;
        Map<String, StringBuilder> bodies = new LinkedHashMap<>();
        Map<String, String> senders = new LinkedHashMap<>();
        Map<String, Long> timestamps = new LinkedHashMap<>();
        for (SmsMessage message : messages) {
            String sender = message.getOriginatingAddress() == null ? "" : message.getOriginatingAddress();
            long at = message.getTimestampMillis();
            String key = sender + "|" + at;
            bodies.computeIfAbsent(key, ignored -> new StringBuilder()).append(message.getMessageBody() == null ? "" : message.getMessageBody());
            senders.put(key, sender);
            timestamps.put(key, at);
        }
        boolean queued = false;
        for (Map.Entry<String, StringBuilder> item : bodies.entrySet()) {
            String body = item.getValue().toString();
            if (SmsPrefilter.shouldCapture(body)) {
                if (SmsOutbox.enqueue(context, senders.get(item.getKey()), body, timestamps.get(item.getKey()))) queued = true;
            }
            // Dropped messages (OTP / balance-only / non-financial) are never queued or logged.
        }
        if (queued) SmsSyncWorker.enqueue(context.getApplicationContext());
    }
}
