"""Delete expired guest accounts with their documents and files.

Guests are also purged opportunistically whenever a new guest session starts,
so a cron job is optional: ``python manage.py purge_guests --hours 24``.
"""

from django.conf import settings
from django.core.management.base import BaseCommand

from documents.views import purge_expired_guests


class Command(BaseCommand):
    help = 'Delete guest accounts older than --hours (default GUEST_RETENTION_HOURS).'

    def add_arguments(self, parser):
        parser.add_argument('--hours', type=int, default=settings.GUEST_RETENTION_HOURS)

    def handle(self, *args, **options):
        removed = purge_expired_guests(options['hours'])
        self.stdout.write(self.style.SUCCESS(f'Removed {removed} expired guest account(s).'))
