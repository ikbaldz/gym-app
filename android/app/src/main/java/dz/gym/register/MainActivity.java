package dz.gym.register;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

public class MainActivity extends BridgeActivity {

    // SHA-256 of the owner's signing certificate, as "apksigner verify --print-certs" prints it.
    private static final String SIGNER = "ee7656b81ad954e694ad2c3c204566511493b56af44e7385003d5d5f328cf392";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // An edited APK has to be signed again, with another key. This stops casual repackaging, not someone who also removes the check.
        if (!BuildConfig.DEBUG && !signedByOwner()) {
            finishAndRemoveTask();
            return;
        }
        EdgeToEdge.enable(this);
    }

    // GET_SIGNATURES is the call that exists on Android 8, and it reports the first signer also after a key rotation.
    @SuppressWarnings("deprecation")
    private boolean signedByOwner() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), PackageManager.GET_SIGNATURES);
            for (Signature signature : info.signatures) {
                StringBuilder hex = new StringBuilder();
                for (byte b : MessageDigest.getInstance("SHA-256").digest(signature.toByteArray())) {
                    hex.append(String.format("%02x", b & 0xff));
                }
                if (!SIGNER.contentEquals(hex)) return false;
            }
            return info.signatures.length > 0;
        } catch (PackageManager.NameNotFoundException | NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
