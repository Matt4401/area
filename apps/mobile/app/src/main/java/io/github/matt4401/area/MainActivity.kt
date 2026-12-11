package io.github.matt4401.area

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.runtime.remember
import androidx.compose.ui.unit.IntOffset
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import io.github.matt4401.area.server.AddressState
import io.github.matt4401.area.server.SavedServer
import io.github.matt4401.area.ui.login.LoginPlaceholderScreen
import io.github.matt4401.area.ui.server.ServerSettingsScreen
import io.github.matt4401.area.ui.server.ServerSetupScreen
import io.github.matt4401.area.ui.server.ServerSetupViewModel
import io.github.matt4401.area.ui.theme.AREATheme

// AppCompatActivity (a ComponentActivity) is what lets the EN/FR switch work below Android 13.
class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as AreaApp).container
        setContent {
            AREATheme { AreaRoot(container) }
        }
    }
}

@Composable
private fun AreaRoot(container: AppContainer) {
    val address by container.serverAddress.state.collectAsStateWithLifecycle()
    // First launch: stays true after the address is saved, until the user taps "Continue".
    var onboarding by rememberSaveable { mutableStateOf(false) }
    var changing by rememberSaveable { mutableStateOf(false) }
    // New key per visit so each form starts clean.
    var visit by rememberSaveable { mutableIntStateOf(0) }

    LaunchedEffect(address) { if (address == AddressState.Unset) onboarding = true }

    val screen: Screen = when (val current = address) {
        AddressState.Loading -> Screen.Loading
        AddressState.Unset -> Screen.Setup("first-$visit")
        is AddressState.Set -> when {
            onboarding -> Screen.Setup("first-$visit")
            changing -> Screen.Settings("change-$visit", current.server)
            else -> Screen.Login(current.server.host)
        }
    }

    // Android-style stacking: the incoming page slides over the old one (forward), or the old one slides
    // away off the page underneath (back). Both are opaque and nothing fades, so nothing blinks.
    val layers = remember { floatArrayOf(0f) }
    AnimatedContent(
        targetState = screen,
        transitionSpec = {
            val forward = targetState.depth >= initialState.depth
            layers[0] += if (forward) 1f else -1f
            val slide = tween<IntOffset>(380, easing = EmphasizedDecelerate)
            val enter = slideInHorizontally(slide) { if (forward) it else -it / 4 }
            val exit = slideOutHorizontally(slide) { if (forward) -it / 4 else it }
            (enter togetherWith exit).apply { targetContentZIndex = layers[0] }
        },
        contentKey = { it::class to (it as? Screen.Setup)?.key },
        label = "screen",
    ) { target ->
        when (target) {
            Screen.Loading -> Unit
            is Screen.Setup -> SetupRoute(container, target.key, null) { onboarding = false; visit++ }
            is Screen.Settings -> ChangeRoute(container, target.key, target.server) { changing = false; visit++ }
            is Screen.Login -> LoginPlaceholderScreen(target.host, onChangeServer = { changing = true })
        }
    }
}

private val EmphasizedDecelerate = CubicBezierEasing(0.05f, 0.7f, 0.1f, 1f)

private sealed interface Screen {
    val depth: Int get() = when (this) { is Settings -> 2; is Login -> 1; else -> 0 }

    data object Loading : Screen
    data class Setup(val key: String) : Screen
    data class Settings(val key: String, val server: SavedServer) : Screen
    data class Login(val host: String) : Screen
}

@Composable
private fun viewModelFor(container: AppContainer, key: String, current: SavedServer?) =
    viewModel<ServerSetupViewModel>(key = key, factory = viewModelFactory {
        initializer {
            ServerSetupViewModel(container.serverAddress, container.serverChecker, BuildConfig.DEBUG, current)
        }
    })

@Composable
private fun SetupRoute(container: AppContainer, key: String, current: SavedServer?, onContinue: () -> Unit) =
    ServerSetupScreen(viewModelFor(container, key, current), onContinue)

@Composable
private fun ChangeRoute(container: AppContainer, key: String, current: SavedServer, onClose: () -> Unit) =
    ServerSettingsScreen(viewModelFor(container, key, current), current, onClose)
