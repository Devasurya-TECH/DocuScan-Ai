"""Every document now belongs to a user.

Earlier versions allowed anonymous uploads (user = NULL) and shared them
through a 'demo' account. Those rows are re-assigned to a 'legacy' account
before the column becomes NOT NULL, so no data is lost.
"""

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def assign_orphans(apps, schema_editor):
    Document = apps.get_model('documents', 'Document')
    User = apps.get_model(*settings.AUTH_USER_MODEL.split('.'))
    orphans = Document.objects.filter(user__isnull=True)
    if orphans.exists():
        legacy, _ = User.objects.get_or_create(username='legacy', defaults={'password': '!'})
        orphans.update(user=legacy)


class Migration(migrations.Migration):

    dependencies = [
        ('documents', '0007_portfolio_overhaul'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RunPython(assign_orphans, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='document',
            name='user',
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='documents', to=settings.AUTH_USER_MODEL),
        ),
    ]
