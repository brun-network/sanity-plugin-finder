import {renderStudio} from 'sanity'
import {structureTool} from 'sanity/structure'
import {praxiInput} from '@brun-network/sanity-plugin-praxi'

import {finder} from '../../src/index.tsx'
import {schemaTypes} from './schema.tsx'

declare const __CONFIG__: {projectId: string; dataset: string; apiHost: string}

renderStudio(document.getElementById('sanity')!, {
  ...__CONFIG__,
  title: 'Finder lab',
  plugins: [structureTool(), finder(), praxiInput()],
  schema: {types: schemaTypes},
  releases: {enabled: false},
  scheduledDrafts: {enabled: false},
  document: {comments: {enabled: false}},
  tasks: {enabled: false},
})
