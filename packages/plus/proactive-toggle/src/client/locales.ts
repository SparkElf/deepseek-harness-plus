/** English master-switch copy. */
export const en = {
  'settings.title': 'Enable proactive agent',
  'settings.description': 'One switch for proactive-agent automation tasks, skills, and proactive memory; ordinary memory is unaffected',
  'settings.details': 'Off pauses every proactive schedule (including the 30-minute patrol heartbeat), disables the proactive-agent skill, and stops proactive-perception writes and proactive recall. Saved proposals stay readable but are no longer delivered. Ordinary memory, the memory guardian, and everyday recall are completely unaffected. On restores them.',
  'settings.detailsLabel': 'About the proactive agent switch',
  'settings.error': 'Could not save. Please try again.',
}

/** Keys shared by every dictionary. */
export type ProactiveToggleKey = keyof typeof en

/** Chinese master-switch copy. */
export const zh: Record<ProactiveToggleKey, string> = {
  'settings.title': '启用主动型智能体',
  'settings.description': '一键禁用/启用主动型智能体相关的自动化任务、技能与主动记忆；不影响普通记忆',
  'settings.details': '关闭后暂停全部主动型定时任务（含 30 分钟巡检心跳）、停用 proactive-agent 技能、停止主动感知写入与主动召回；已存提案保留可查但不再投递。普通记忆、记忆守护与日常召回完全不受影响。重新开启即恢复。',
  'settings.detailsLabel': '主动型智能体开关说明',
  'settings.error': '保存失败，请重试',
}

/** Japanese master-switch copy. */
export const ja: Record<ProactiveToggleKey, string> = {
  'settings.title': 'プロアクティブエージェントを有効化',
  'settings.description': 'プロアクティブエージェントの自動化タスク・スキル・プロアクティブ記憶をワンクリックで無効化/有効化。通常の記憶には影響しません',
  'settings.details': 'オフにすると、すべてのプロアクティブスケジュール（30分巡回ハートビートを含む）を一時停止し、proactive-agentスキルを無効化し、プロアクティブ知覚の書き込みとプロアクティブ召回を停止します。保存済みの提案は閲覧できますが配信されません。通常の記憶・記憶ガーディアン・日常の召回には一切影響しません。オンに戻すと復元されます。',
  'settings.detailsLabel': 'プロアクティブエージェントスイッチについて',
  'settings.error': '保存できませんでした。再試行してください。',
}

/** Spanish master-switch copy. */
export const es: Record<ProactiveToggleKey, string> = {
  'settings.title': 'Activar agente proactivo',
  'settings.description': 'Activa o desactiva con un clic las tareas automatizadas, las habilidades y la memoria proactiva del agente proactivo; la memoria ordinaria no se ve afectada',
  'settings.details': 'Al desactivarlo se pausan todas las programaciones proactivas (incluido el latido de patrulla de 30 minutos), se desactiva la habilidad proactive-agent y se detienen la escritura de percepción proactiva y la recuperación proactiva. Las propuestas guardadas siguen siendo consultables pero ya no se entregan. La memoria ordinaria, el guardián de memoria y la recuperación cotidiana no se ven afectadas en absoluto. Al reactivarlo se restauran.',
  'settings.detailsLabel': 'Acerca del interruptor del agente proactivo',
  'settings.error': 'No se pudo guardar. Inténtalo de nuevo.',
}

/** French master-switch copy. */
export const fr: Record<ProactiveToggleKey, string> = {
  'settings.title': "Activer l'agent proactif",
  'settings.description': "Activez ou désactivez en un clic les tâches automatisées, les compétences et la mémoire proactive de l'agent proactif ; la mémoire ordinaire n'est pas affectée",
  'settings.details': "La désactivation met en pause toutes les planifications proactives (y compris le battement de patrouille de 30 minutes), désactive la compétence proactive-agent et arrête l'écriture de perception proactive et le rappel proactif. Les propositions enregistrées restent consultables mais ne sont plus livrées. La mémoire ordinaire, le gardien de mémoire et le rappel quotidien ne sont absolument pas affectés. La réactivation les restaure.",
  'settings.detailsLabel': "À propos de l'interrupteur de l'agent proactif",
  'settings.error': 'Enregistrement impossible. Veuillez réessayer.',
}

/** German master-switch copy. */
export const de: Record<ProactiveToggleKey, string> = {
  'settings.title': 'Proaktiven Agenten aktivieren',
  'settings.description': 'Aktiviert oder deaktiviert mit einem Klick die Automatisierungsaufgaben, Fähigkeiten und das proaktive Gedächtnis des proaktiven Agenten; das normale Gedächtnis bleibt unberührt',
  'settings.details': 'Beim Ausschalten werden alle proaktiven Zeitpläne (einschließlich des 30-Minuten-Patrouillen-Heartbeats) pausiert, die proactive-agent-Fähigkeit deaktiviert und proaktive Wahrnehmungsschreibvorgänge sowie proaktive Abrufe gestoppt. Gespeicherte Vorschläge bleiben lesbar, werden aber nicht mehr zugestellt. Das normale Gedächtnis, der Gedächtniswächter und alltägliche Abrufe sind überhaupt nicht betroffen. Beim Wiedereinschalten werden sie wiederhergestellt.',
  'settings.detailsLabel': 'Über den Schalter des proaktiven Agenten',
  'settings.error': 'Speichern fehlgeschlagen. Bitte erneut versuchen.',
}

/** Russian master-switch copy. */
export const ru: Record<ProactiveToggleKey, string> = {
  'settings.title': 'Включить проактивного агента',
  'settings.description': 'Одним переключателем отключает/включает автоматические задачи, навыки и проактивную память проактивного агента; обычная память не затрагивается',
  'settings.details': 'Выключение приостанавливает все проактивные расписания (включая 30-минутный патрульный heartbeat), отключает навык proactive-agent и останавливает запись проактивного восприятия и проактивный отзыв. Сохранённые предложения остаются доступными для просмотра, но больше не доставляются. Обычная память, страж памяти и повседневный отзыв полностью не затрагиваются. Повторное включение восстанавливает их.',
  'settings.detailsLabel': 'О переключателе проактивного агента',
  'settings.error': 'Не удалось сохранить. Попробуйте ещё раз.',
}

/** Portuguese master-switch copy. */
export const pt: Record<ProactiveToggleKey, string> = {
  'settings.title': 'Ativar agente proativo',
  'settings.description': 'Ativa ou desativa com um clique as tarefas automatizadas, as habilidades e a memória proativa do agente proativo; a memória comum não é afetada',
  'settings.details': 'Ao desativar, todas as agendas proativas (incluindo o heartbeat de patrulha de 30 minutos) são pausadas, a habilidade proactive-agent é desativada e a escrita de percepção proativa e a recuperação proativa são interrompidas. As propostas salvas continuam consultáveis, mas não são mais entregues. A memória comum, o guardião de memória e a recuperação cotidiana não são afetadas de forma alguma. Ao reativar, tudo é restaurado.',
  'settings.detailsLabel': 'Sobre o interruptor do agente proativo',
  'settings.error': 'Não foi possível salvar. Tente novamente.',
}
