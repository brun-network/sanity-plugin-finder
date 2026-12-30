import {renderStudio} from 'sanity'
import {structureTool} from 'sanity/structure'
import {praxiInput} from '@brun-network/sanity-plugin-praxi'

import {finder, finderList} from '../../src/index.tsx'
import type {FinderListFolderProps, FinderListItemProps} from '../../src/index.tsx'
import {schemaTypes} from './schema.tsx'

declare const __CONFIG__: {projectId: string; dataset: string; apiHost: string}

const Picture = ({document}: FinderListItemProps) => (
  <div data-testid='picture' style={{aspectRatio: '1', background: String(document.color)}} />
)
const Card = ({document, title, selected}: FinderListItemProps) => (
  <div data-testid='card' data-chosen={selected} style={{height: 180, background: String(document.color)}}>
    {title} for {String(document.client)}
  </div>
)
const Shelf = ({folder, count}: FinderListFolderProps) => (
  <div data-testid='shelf'>{`${folder.title} (${count})`}</div>
)

renderStudio(document.getElementById('sanity')!, {
  ...__CONFIG__,
  title: 'Finder lab',
  plugins: [
    finder(),
    praxiInput(),
    structureTool({
      structure: (S, context) =>
        S.list()
          .title('Content')
          .items([
            finderList(S, context, {
              type: 'project',
              title: 'Projects',
              views: ['tiles', 'list', 'strip'],
              fields: 'color',
              components: {preview: Picture},
            }),
            finderList(S, context, {
              type: 'project',
              id: 'cards',
              title: 'Cards',
              views: ['strip'],
              arrangement: 'mixed',
              tile: {width: 220, height: 180},
              fields: 'color, client',
              components: {item: Card, folder: Shelf},
            }),
            finderList(S, context, {
              type: 'project',
              id: 'plain',
              title: 'Plain',
              folders: false,
              filter: 'client != $hidden',
              params: {hidden: 'Hidden'},
            }),
            ...S.documentTypeListItems().filter((item) => item.getId() !== 'project'),
          ]),
    }),
  ],
  schema: {types: schemaTypes},
  releases: {enabled: false},
  scheduledDrafts: {enabled: false},
  document: {comments: {enabled: false}},
  tasks: {enabled: false},
})
