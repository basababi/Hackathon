package mn.hursurh.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.PluginCall;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Android's own "save to" screen. The share sheet offers no way to keep a file on a phone without a Google account.
 * The page writes the file to the cache first, because Android limits how much a waiting call may hold.
 */
@CapacitorPlugin(name = "SaveFile")
public class SaveFilePlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        if (!cached(call).isFile()) {
            call.reject("The file is missing");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, cached(call).getName());
        try {
            startActivityForResult(call, intent, "write");
        } catch (ActivityNotFoundException error) {
            call.reject("This phone has no save screen", "UNAVAILABLE");
        }
    }

    @ActivityCallback
    private void write(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri target = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || target == null) {
            call.reject("Save canceled", "CANCELED");
            return;
        }
        try (
            InputStream in = new FileInputStream(cached(call));
            OutputStream out = getContext().getContentResolver().openOutputStream(target, "wt")
        ) {
            if (out == null) throw new IOException("The chosen place cannot be written");
            byte[] buffer = new byte[16384];
            for (int count = in.read(buffer); count != -1; count = in.read(buffer)) out.write(buffer, 0, count);
            call.resolve();
        } catch (IOException | SecurityException error) {
            call.reject(error.getMessage(), "WRITE", error);
        }
    }

    /** Only a plain file name in the app's own cache folder. */
    private File cached(PluginCall call) {
        return new File(getContext().getCacheDir(), new File(call.getString("name", "")).getName());
    }
}
