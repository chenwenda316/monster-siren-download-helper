<script setup>
import i0 from 'bootstrap-icons/icons/arrow-clockwise.svg?raw'
import i1 from 'bootstrap-icons/icons/chevron-left.svg?raw'
import i2 from 'bootstrap-icons/icons/chevron-right.svg?raw'
import i3 from 'bootstrap-icons/icons/disc.svg?raw'
import i4 from 'bootstrap-icons/icons/download.svg?raw'
import i5 from 'bootstrap-icons/icons/file-earmark-zip.svg?raw'
import i6 from 'bootstrap-icons/icons/folder2-open.svg?raw'
import i7 from 'bootstrap-icons/icons/gear.svg?raw'
import i8 from 'bootstrap-icons/icons/info-circle.svg?raw'
import i9 from 'bootstrap-icons/icons/search.svg?raw'
import i10 from 'bootstrap-icons/icons/x-lg.svg?raw'
import i11 from 'bootstrap-icons/icons/check2-circle.svg?raw'
import i12 from 'bootstrap-icons/icons/music-note-list.svg?raw'
import i13 from 'bootstrap-icons/icons/exclamation-circle.svg?raw'
import i14 from 'bootstrap-icons/icons/cloud-arrow-down.svg?raw'
import i15 from 'bootstrap-icons/icons/check-lg.svg?raw'
import i16 from 'bootstrap-icons/icons/collection.svg?raw'
import i17 from 'bootstrap-icons/icons/arrow-down-circle.svg?raw'
import i18 from 'bootstrap-icons/icons/sliders.svg?raw'
import i19 from 'bootstrap-icons/icons/journal-text.svg?raw'
defineProps({name:String})
const icons = {'arrow-clockwise':i0, 'chevron-left':i1, 'chevron-right':i2, 'disc':i3, 'download':i4, 'file-earmark-zip':i5, 'folder2-open':i6, 'gear':i7, 'info-circle':i8, 'search':i9, 'x-lg':i10, 'check2-circle':i11, 'music-note-list':i12, 'exclamation-circle':i13, 'cloud-arrow-down':i14, 'check-lg':i15, 'collection':i16, 'arrow-down-circle':i17, 'sliders':i18, 'journal-text':i19}
</script>
<template><span class="icon" aria-hidden="true" v-html="icons[name]" /></template>
