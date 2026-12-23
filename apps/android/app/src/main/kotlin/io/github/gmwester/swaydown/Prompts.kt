package io.github.gmwester.swaydown

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.widget.EditText
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PromptDelegate
import org.mozilla.geckoview.GeckoSession.PromptDelegate.BasePrompt
import org.mozilla.geckoview.GeckoSession.PromptDelegate.ButtonPrompt
import org.mozilla.geckoview.GeckoSession.PromptDelegate.ChoicePrompt
import org.mozilla.geckoview.GeckoSession.PromptDelegate.PromptResponse
import org.mozilla.geckoview.GeckoSession.PromptDelegate.SharePrompt

/** What the page asks the person, in Android's own dialogs. */
class Prompts(private val activity: () -> Activity?) : PromptDelegate {
    override fun onAlertPrompt(session: GeckoSession, prompt: PromptDelegate.AlertPrompt) = ask(prompt) { _ ->
        setMessage(prompt.message)
        setPositiveButton(android.R.string.ok, null)
    }

    override fun onButtonPrompt(session: GeckoSession, prompt: ButtonPrompt) = ask(prompt) { answer ->
        setMessage(prompt.message)
        setPositiveButton(android.R.string.ok) { _, _ -> answer(prompt.confirm(ButtonPrompt.Type.POSITIVE)) }
        setNegativeButton(android.R.string.cancel) { _, _ -> answer(prompt.confirm(ButtonPrompt.Type.NEGATIVE)) }
    }

    override fun onTextPrompt(session: GeckoSession, prompt: PromptDelegate.TextPrompt) = ask(prompt) { answer ->
        val field = EditText(context).apply { setText(prompt.defaultValue) }
        setMessage(prompt.message)
        setView(field)
        setPositiveButton(android.R.string.ok) { _, _ -> answer(prompt.confirm(field.text.toString())) }
        setNegativeButton(android.R.string.cancel, null)
    }

    override fun onChoicePrompt(session: GeckoSession, prompt: ChoicePrompt) = ask(prompt) { answer ->
        val choices = prompt.choices.flatMap { it.items?.toList() ?: listOf(it) }.filter { !it.disabled && !it.separator }
        val names = choices.map { it.label }.toTypedArray()
        if (prompt.type == ChoicePrompt.Type.MULTIPLE) {
            val chosen = choices.map { it.selected }.toBooleanArray()
            setMultiChoiceItems(names, chosen) { _, which, on -> chosen[which] = on }
            setPositiveButton(android.R.string.ok) { _, _ -> answer(prompt.confirm(choices.filterIndexed { index, _ -> chosen[index] }.toTypedArray())) }
        } else {
            setSingleChoiceItems(names, choices.indexOfFirst { it.selected }) { dialog, which ->
                answer(prompt.confirm(choices[which]))
                dialog.dismiss()
            }
        }
    }

    override fun onSharePrompt(session: GeckoSession, prompt: SharePrompt): GeckoResult<PromptResponse> {
        val shown = activity() ?: return GeckoResult.fromValue(prompt.dismiss())
        val message = Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, listOfNotNull(prompt.text, prompt.uri).filter { it.isNotBlank() }.joinToString("\n"))
            .putExtra(Intent.EXTRA_SUBJECT, prompt.title)
        shown.startActivity(Intent.createChooser(message, null))
        return GeckoResult.fromValue(prompt.confirm(SharePrompt.Result.SUCCESS))
    }

    /** A page that is about to lose what somebody typed. Nobody types much here, and Back should go back. */
    override fun onBeforeUnloadPrompt(session: GeckoSession, prompt: PromptDelegate.BeforeUnloadPrompt): GeckoResult<PromptResponse> =
        GeckoResult.fromValue(prompt.confirm(AllowOrDeny.ALLOW))

    private fun ask(prompt: BasePrompt, fill: AlertDialog.Builder.(answer: (PromptResponse) -> Unit) -> Unit): GeckoResult<PromptResponse> {
        val shown = activity() ?: return GeckoResult.fromValue(prompt.dismiss())
        val result = GeckoResult<PromptResponse>()
        AlertDialog.Builder(shown)
            .setTitle(prompt.title)
            .apply { fill { result.complete(it) } }
            // Also when it was answered, but then it is complete already.
            .setOnDismissListener { if (!prompt.isComplete) result.complete(prompt.dismiss()) }
            .show()
        return result
    }
}
