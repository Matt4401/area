package io.github.matt4401.area.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp

private val ButtonShape = RoundedCornerShape(28.dp)

@Composable
private fun ButtonContent(text: String, icon: ImageVector?) {
    Text(text, style = MaterialTheme.typography.labelLarge)
    if (icon != null) {
        Spacer(Modifier.width(10.dp))
        Icon(icon, contentDescription = null, Modifier.size(24.dp))
    }
}

@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    shape: RoundedCornerShape = ButtonShape,
) = Button(onClick, modifier.fillMaxWidth().height(56.dp), enabled = enabled, shape = shape) { ButtonContent(text, icon) }

@Composable
fun TonalButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    shape: RoundedCornerShape = ButtonShape,
) = FilledTonalButton(onClick, modifier.height(56.dp), shape = shape) { ButtonContent(text, null) }

@Composable
fun LinkButton(text: String, modifier: Modifier = Modifier, onClick: () -> Unit) =
    TextButton(onClick, modifier.fillMaxWidth().height(48.dp).padding(top = 4.dp)) {
        Text(text, style = MaterialTheme.typography.labelLarge)
    }

/** The server address field: link icon, floating label, helper or error text underneath. */
@Composable
fun ServerField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    helper: String,
    modifier: Modifier = Modifier,
    placeholder: String? = null,
    error: String? = null,
    locked: Boolean = false,
    onGo: () -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.fillMaxWidth(),
        readOnly = locked,
        label = { Text(label) },
        placeholder = placeholder?.let { { Text(it) } },
        leadingIcon = { Icon(AreaIcons.Link, contentDescription = null) },
        trailingIcon = when {
            error != null -> ({ Icon(AreaIcons.ErrorCircle, contentDescription = null) })
            locked -> ({ Icon(AreaIcons.Check, contentDescription = null, tint = scheme.primary) })
            else -> null
        },
        supportingText = {
            Text(error ?: helper, Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        },
        isError = error != null,
        singleLine = true,
        shape = RoundedCornerShape(16.dp),
        colors = if (locked) {
            OutlinedTextFieldDefaults.colors(
                focusedBorderColor = scheme.outlineVariant,
                unfocusedBorderColor = scheme.outlineVariant,
            )
        } else {
            OutlinedTextFieldDefaults.colors()
        },
        keyboardOptions = KeyboardOptions(
            capitalization = KeyboardCapitalization.None,
            autoCorrectEnabled = false,
            keyboardType = KeyboardType.Uri,
            imeAction = ImeAction.Go,
        ),
        keyboardActions = KeyboardActions(onGo = { onGo() }),
    )
}

/** Tinted message with a leading icon, used for errors and for the sign-out warning. */
@Composable
fun MessageCard(
    text: String,
    icon: ImageVector,
    container: Color,
    content: Color,
    modifier: Modifier = Modifier,
    live: Boolean = false,
) {
    Surface(modifier.fillMaxWidth(), shape = RoundedCornerShape(24.dp), color = container, contentColor = content) {
        Row(
            Modifier.padding(horizontal = 20.dp, vertical = 16.dp)
                .then(if (live) Modifier.semantics { liveRegion = LiveRegionMode.Polite } else Modifier),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Icon(icon, contentDescription = null, Modifier.size(24.dp))
            Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        }
    }
}
