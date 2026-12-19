from django.contrib import admin

from .models import Document


@admin.register(Document)
class DocumentAdmin(admin.ModelAdmin):
    list_display = ('id', 'title', 'user', 'status', 'document_type', 'page_count', 'average_confidence', 'created_at')
    list_filter = ('status', 'document_type')
    search_fields = ('title', 'user__username')
    readonly_fields = ('created_at', 'updated_at')
