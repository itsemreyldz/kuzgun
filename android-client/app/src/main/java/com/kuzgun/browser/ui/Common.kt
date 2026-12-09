package com.kuzgun.browser.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Glass surface: rgba(18,18,22,0.72) + 1px hairline. (Blur needs API 31+, so the fill stays opaque enough on its own.) */
@Composable
fun Glass(
    modifier: Modifier = Modifier,
    shape: RoundedCornerShape = RoundedCornerShape(16.dp),
    content: @Composable () -> Unit,
) {
    Surface(
        modifier = modifier,
        shape = shape,
        color = LocalKz.current.glass,
        border = BorderStroke(1.dp, Kz.Line),
        content = content,
    )
}

/** `NODE #00418 • XCHACHA20 ACTIVE • 0 LEAKS` style monospace line. */
@Composable
fun Mono(text: String, modifier: Modifier = Modifier, color: Color = Kz.InkDim) {
    Text(
        text = text.uppercase(com.kuzgun.browser.model.Lang.locale),
        modifier = modifier,
        color = color,
        fontFamily = FontFamily.Monospace,
        fontSize = 11.sp,
        letterSpacing = 0.9.sp,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

/** Switch row with a ≥56dp touch target; the whole row toggles. */
@Composable
fun SwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit, description: String? = null) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 56.dp)
            .toggleable(value = checked, role = Role.Switch, onValueChange = onChange)
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, color = Kz.Ink)
            if (description != null) Text(description, color = Kz.InkDim, fontSize = 12.sp)
        }
        Switch(
            checked = checked,
            onCheckedChange = null, // the row owns the single touch target
            colors = SwitchDefaults.colors(checkedThumbColor = Kz.Black, checkedTrackColor = LocalKz.current.accent),
        )
    }
}
