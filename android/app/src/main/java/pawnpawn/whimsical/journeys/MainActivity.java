package pawnpawn.whimsical.journeys;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // Фон игры (#131824): полосы состояния и навигации тёмные, значки на них светлые
    // независимо от светлой/тёмной темы телефона.
    private static final int APP_BACKGROUND = Color.parseColor("#131824");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this, SystemBarStyle.dark(APP_BACKGROUND), SystemBarStyle.dark(APP_BACKGROUND));
        getWindow().getDecorView().setBackgroundColor(APP_BACKGROUND);
    }
}
