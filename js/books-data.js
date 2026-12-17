/* Book categories, ages and the curated library. */
const bookCategories = {
  manga: { label: 'Manga y anime', subjects: ['manga', 'Japanese comics', 'cómics japoneses'] },
  fantasy: { label: 'Fantasía', subjects: ['fantasy fiction', 'fantasy', 'fantasía'] },
  romance: { label: 'Romance', subjects: ['romance fiction', 'love stories', 'novelas románticas'] },
  mystery: { label: 'Misterio', subjects: ['mystery fiction', 'detective and mystery stories', 'novelas de misterio'] },
  scifi: { label: 'Ciencia ficción', subjects: ['science fiction', 'ciencia ficción'] },
  adventure: { label: 'Aventura', subjects: ['adventure fiction', 'adventure stories', 'novelas de aventuras'] },
  classics: { label: 'Clásicos', subjects: ['classics', 'classic literature', 'clásicos de la literatura'] },
  nonfiction: { label: 'No ficción', subjects: ['nonfiction', 'biography', 'no ficción', 'biografías'] }
};
const bookAges = {
  children: { label: 'Infantil', subjects: ["children's fiction", "children's literature", 'picture books', 'literatura infantil'] },
  teen: { label: 'Juvenil', subjects: ['young adult fiction', 'young adult literature', 'young adult graphic novels', 'literatura juvenil'] },
  adult: { label: 'Adultos', subjects: ['adult fiction', 'adult literature', 'literatura para adultos'] }
};
const verifiedBooks = [{
  key: 'isbn:9786073902274', title: 'El perfume del rey', author: 'Karine Bernal Lobo',
  categories: ['fantasy', 'romance'], age: 'teen',
  source: 'Planeta', url: 'https://www.planetadelibros.com/libro-el-perfume-del-rey/379841?soporte=379841',
  coverUrl: 'https://proassetspdlcom.cdnstatics2.com/usuaris/libros/thumbs/a38b167d-8cb8-4934-bcd4-3dcd49134202/d_295_510/portada_el-perfume-del-rey_karine-bernal-lobo_202310231126.webp'
}];

const featuredBooks = [
  ['9781421530543', 'Pokémon Adventures, vol. 1', 'Hidenori Kusaka', 'children', ['manga', 'adventure']],
  ['9781421575414', 'The Legend of Zelda: A Link to the Past', 'Shotaro Ishinomori', 'children', ['manga', 'fantasy', 'adventure']],
  ['9781569319017', 'One Piece, vol. 1', 'Eiichiro Oda', 'teen', ['manga', 'fantasy', 'adventure']],
  ['9781569319000', 'Naruto, vol. 1', 'Masashi Kishimoto', 'teen', ['manga', 'fantasy', 'adventure']],
  ['9781421597126', 'Demon Slayer: Kimetsu no Yaiba, vol. 1', 'Koyoharu Gotouge', 'teen', ['manga', 'fantasy']],
  ['9781421587660', 'Haikyu!!, vol. 1', 'Haruichi Furudate', 'teen', ['manga']],
  ['9781974715466', 'Spy × Family, vol. 1', 'Tatsuya Endo', 'teen', ['manga', 'adventure']],
  ['9781421569062', 'Monster: The Perfect Edition, vol. 1', 'Naoki Urasawa', 'adult', ['manga', 'mystery']],
  ['9781612620244', 'Attack on Titan, vol. 1', 'Hajime Isayama', 'adult', ['manga', 'fantasy']],
  ['9780439708180', 'Harry Potter and the Sorcerer’s Stone', 'J. K. Rowling', 'children', ['fantasy', 'adventure']],
  ['9780786838653', 'The Lightning Thief', 'Rick Riordan', 'children', ['fantasy', 'adventure']],
  ['9780064404990', 'The Lion, the Witch and the Wardrobe', 'C. S. Lewis', 'children', ['fantasy', 'classics']],
  ['9780142410318', 'Matilda', 'Roald Dahl', 'children', ['fantasy', 'classics']],
  ['9780064400558', 'Charlotte’s Web', 'E. B. White', 'children', ['classics']],
  ['9780440414803', 'Holes', 'Louis Sachar', 'children', ['mystery', 'adventure']],
  ['9780316058438', 'The Mysterious Benedict Society', 'Trenton Lee Stewart', 'children', ['mystery', 'adventure']],
  ['9780312367558', 'A Wrinkle in Time', 'Madeleine L’Engle', 'children', ['scifi', 'adventure']],
  ['9780241558355', 'Fantastic Mr Fox', 'Roald Dahl', 'children', ['adventure', 'classics']],
  ['9788432214233', 'Manolito Gafotas', 'Elvira Lindo', 'children', ['classics']],
  ['9788467502695', 'Memorias de Idhún I. La Resistencia', 'Laura Gallego', 'teen', ['fantasy', 'adventure']],
  ['9786125027306', 'El príncipe de la niebla', 'Carlos Ruiz Zafón', 'teen', ['fantasy', 'mystery']],
  ['9781250027436', 'Shadow and Bone', 'Leigh Bardugo', 'teen', ['fantasy', 'adventure']],
  ['9781250076960', 'Six of Crows', 'Leigh Bardugo', 'teen', ['fantasy', 'adventure']],
  ['9780316310277', 'The Cruel Prince', 'Holly Black', 'teen', ['fantasy', 'romance']],
  ['9780439023481', 'The Hunger Games', 'Suzanne Collins', 'teen', ['scifi', 'adventure']],
  ['9780062024039', 'Divergent', 'Veronica Roth', 'teen', ['scifi', 'adventure']],
  ['9780142424179', 'The Fault in Our Stars', 'John Green', 'teen', ['romance']],
  ['9781442426719', 'To All the Boys I’ve Loved Before', 'Jenny Han', 'teen', ['romance']],
  ['9781524714680', 'One of Us Is Lying', 'Karen M. McManus', 'teen', ['mystery']],
  ['9781984896391', 'A Good Girl’s Guide to Murder', 'Holly Jackson', 'teen', ['mystery']],
  ['9780375842207', 'The Book Thief', 'Markus Zusak', 'teen', ['adventure']],
  ['9780547928227', 'The Hobbit', 'J. R. R. Tolkien', 'teen', ['fantasy', 'adventure', 'classics']],
  ['9780316229296', 'The Fifth Season', 'N. K. Jemisin', 'adult', ['fantasy']],
  ['9780765326355', 'The Way of Kings', 'Brandon Sanderson', 'adult', ['fantasy', 'adventure']],
  ['9780593441275', 'Book Lovers', 'Emily Henry', 'adult', ['romance']],
  ['9781984806758', 'Beach Read', 'Emily Henry', 'adult', ['romance']],
  ['9780141439518', 'Pride and Prejudice', 'Jane Austen', 'adult', ['romance', 'classics']],
  ['9780062073501', 'And Then There Were None', 'Agatha Christie', 'adult', ['mystery', 'classics']],
  ['9780062073495', 'Murder on the Orient Express', 'Agatha Christie', 'adult', ['mystery', 'classics']],
  ['9780441172719', 'Dune', 'Frank Herbert', 'adult', ['scifi', 'adventure', 'classics']],
  ['9780553293357', 'Foundation', 'Isaac Asimov', 'adult', ['scifi', 'classics']],
  ['9780593135204', 'Project Hail Mary', 'Andy Weir', 'adult', ['scifi', 'adventure']],
  ['9780553380163', 'A Brief History of Time', 'Stephen Hawking', 'adult', ['nonfiction']],
  ['9780812984965', 'The Diary of a Young Girl', 'Anne Frank', 'teen', ['nonfiction', 'classics']],
  ['9780399590504', 'Educated', 'Tara Westover', 'adult', ['nonfiction']],
  ['9780735211292', 'Atomic Habits', 'James Clear', 'adult', ['nonfiction']],
  ['9780385545969', 'The Wager', 'David Grann', 'adult', ['nonfiction', 'adventure']]
].map(([isbn, title, author, age, categories]) => ({
  key: 'isbn:' + isbn, isbn, title, author, age, categories,
  url: 'https://openlibrary.org/isbn/' + isbn
}));
