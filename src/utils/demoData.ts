/**
 * Placeholder/sample data used ONLY by the Test/Demo account (MBC-TESTE-DEMO01).
 * New accounts must never receive any of this data.
 */

export const getDemoDateStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const getDemoReminders = (): any[] => [
  {
    id: 'rem-demo-1',
    title: 'Beber 500ml de Água 💧',
    mode: 'timer',
    durationSeconds: 300,
    targetTimestamp: Date.now() + 300000,
    paused: false,
    category: 'Saúde',
    priority: 'media',
    soundEnabled: true,
    status: 'active',
    createdAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  }
];

export const getDemoBookTracker = (): any => {
  const today = new Date();
  const past = (daysAgo: number) => {
    const d = new Date(today);
    d.setDate(today.getDate() - daysAgo);
    return d.toISOString().split('T')[0];
  };
  return {
    bookName: 'Hábitos Atômicos',
    totalPages: 250,
    deadlineDays: 14,
    pagesRead: 53,
    startedDate: past(5),
    history: [
      { date: past(4), pagesReadToday: 15, dailyTarget: 18 },
      { date: past(3), pagesReadToday: 20, dailyTarget: 18 },
      { date: past(2), pagesReadToday: 18, dailyTarget: 18 },
      { date: past(0), pagesReadToday: 12, dailyTarget: 18 }
    ]
  };
};

export const getDemoBibleTracker = (): any => {
  const today = new Date();
  const past = (daysAgo: number) => {
    const d = new Date(today);
    d.setDate(today.getDate() - daysAgo);
    return d.toISOString().split('T')[0];
  };
  return {
    vezesNoAno: 1,
    capitulosJaLidos: 16,
    chaptersReadToday: 4,
    lastReadDate: past(0),
    history: [
      { date: past(4), chaptersReadToday: 4, dailyTarget: 4 },
      { date: past(3), chaptersReadToday: 4, dailyTarget: 4 },
      { date: past(2), chaptersReadToday: 4, dailyTarget: 4 },
      { date: past(0), chaptersReadToday: 4, dailyTarget: 4 }
    ]
  };
};

export const DEMO_DAILY_TASKS: any[] = [
  { id: 'dt-1', text: 'Limpar a mente e meditar por 15 minutos', completed: false, xpReward: 10, category: 'O Básico' },
  { id: 'dt-2', text: 'Treino de alta intensidade na academia', completed: false, xpReward: 10, category: 'O Básico' },
  { id: 'dt-3', text: 'Leitura de 10 páginas de livro de desenvolvimento', completed: false, xpReward: 10, category: 'Segundo Cérebro' },
  { id: 'dt-4', text: 'Revisar as metas e projetos da semana', completed: false, xpReward: 10, category: 'Metas' },
  { id: 'dt-5', text: 'Registrar despesas e receitas diárias', completed: false, xpReward: 10, category: 'Canalização' }
];

export const DEMO_GOALS: any[] = [
  {
    id: 'g-1',
    title: 'Dominar Desenvolvimento Full Stack',
    actionsDone: 4,
    actionsTotal: 10,
    completed: false,
    xpReward: 100,
    area: 'Carreira',
    createdAt: '2026-07-01',
    deadline: '2026-12-31',
    notes: [
      { id: 'n-g1-1', date: '2026-07-02', text: 'Instalei o Node.js e iniciei estudos do Express.' },
      { id: 'n-g1-2', date: '2026-07-05', text: 'Configurei banco de dados básico e as primeiras rotas.' }
    ]
  },
  {
    id: 'g-2',
    title: 'Ler 12 livros de alta performance este ano',
    actionsDone: 3,
    actionsTotal: 12,
    completed: false,
    xpReward: 100,
    area: 'Hobbies',
    createdAt: '2026-07-02',
    deadline: '2026-12-31',
    notes: [
      { id: 'n-g2-1', date: '2026-07-04', text: 'Terminei a leitura do livro "Hábitos Atômicos" de James Clear.' }
    ]
  },
  {
    id: 'g-3',
    title: 'Faturar R$ 5.000 com freelas extras',
    actionsDone: 3,
    actionsTotal: 5,
    completed: false,
    xpReward: 100,
    area: 'Financeiro',
    createdAt: '2026-07-03',
    deadline: '2026-09-30',
    notes: [
      { id: 'n-g3-1', date: '2026-07-06', text: 'Fechei o primeiro contrato de freela de landing page!' }
    ]
  },
  {
    id: 'g-4',
    title: 'Desafio Físico de 30 Dias Ininterruptos',
    actionsDone: 30,
    actionsTotal: 30,
    completed: true,
    xpReward: 100,
    area: 'Físico',
    createdAt: '2026-06-12',
    completedAt: '2026-07-12',
    notes: [
      { id: 'n-g4-1', date: '2026-06-15', text: 'Primeiros 3 dias de cardio concluídos sem falhar.' },
      { id: 'n-g4-2', date: '2026-07-12', text: 'Desafio completo! 30 dias ininterruptos de treino extremo.' }
    ]
  }
];

export const DEMO_TIMELINES: any[] = [
  {
    id: 't-1',
    objective: 'Falar Inglês Fluente',
    createdAt: '2026-07-16',
    actions: [
      { id: 'ta-1', text: 'Usar Duolingo (30 min) todos os dias', completed: false, horizon: '1_day' },
      { id: 'ta-2', text: 'Assistir a 1 vídeo no YouTube em inglês', completed: false, horizon: '1_week' },
      { id: 'ta-3', text: 'Ler 1 artigo curto por semana', completed: false, horizon: '1_week' },
      { id: 'ta-4', text: 'Completar 4 semanas sem desanimar', completed: false, horizon: '1_month' },
      { id: 'ta-5', text: 'Fazer 1 conversação experimental de 30 min', completed: false, horizon: '1_month' },
      { id: 'ta-6', text: 'Fazer um curso intensivo de conversação', completed: false, horizon: '1_year' },
      { id: 'ta-7', text: 'Alcançar nível intermediário/avançado', completed: false, horizon: '3_years' },
      { id: 'ta-8', text: 'Falar inglês fluentemente em reuniões de trabalho', completed: false, horizon: '10_years' }
    ]
  },
  {
    id: 't-2',
    objective: 'Maratonista (Correr 42k)',
    createdAt: '2026-07-16',
    actions: [
      { id: 'ta-9', text: 'Caminhar/Correr leve por 20 minutos', completed: false, horizon: '1_day' },
      { id: 'ta-10', text: 'Correr 10k sem parar no final de semana', completed: false, horizon: '1_week' },
      { id: 'ta-11', text: 'Treinar 4 vezes na semana consistentemente', completed: false, horizon: '1_month' },
      { id: 'ta-12', text: 'Correr a primeira Meia Maratona (21k)', completed: false, horizon: '1_year' },
      { id: 'ta-13', text: 'Estabilizar ritmo e treinos de longa distância', completed: false, horizon: '3_years' },
      { id: 'ta-14', text: 'Concluir uma Maratona oficial (42k)', completed: false, horizon: '10_years' }
    ]
  }
];

export const getDemoFinances = (): any[] => {
  const date = getDemoDateStr();
  return [
    { id: 'f-1', type: 'income', amount: 4500.00, category: 'Salário', description: 'Salário Tech Dev', date },
    { id: 'f-2', type: 'income', amount: 1200.00, category: 'Freelance', description: 'Criação de Landing Page', date },
    { id: 'f-3', type: 'expense', amount: 1800.00, category: 'Moradia', description: 'Aluguel & Condomínio', date },
    { id: 'f-4', type: 'expense', amount: 350.00, category: 'Alimentação', description: 'Supermercado Semanal', date },
    { id: 'f-5', type: 'expense', amount: 29.90, category: 'Assinaturas', description: 'MBCplanner Premium', date },
    { id: 'f-6', type: 'expense', amount: 119.00, category: 'Lazer', description: 'Mensalidade Academia', date }
  ];
};

export const DEMO_ROUTINE: any[] = [
  { id: 'rt-1', dayOfWeek: 1, time: '07:00', task: "Acordar, luz solar e copo d'água", completed: true },
  { id: 'rt-2', dayOfWeek: 1, time: '07:30', task: 'Leitura matinal (15 min)', completed: true },
  { id: 'rt-3', dayOfWeek: 1, time: '08:00', task: 'Planejamento diário MBC', completed: true },
  { id: 'rt-4', dayOfWeek: 1, time: '09:00', task: 'Deep Work - Foco inabalável', completed: false },
  { id: 'rt-5', dayOfWeek: 1, time: '14:00', task: 'Estudos / Cursos online', completed: false },
  { id: 'rt-6', dayOfWeek: 1, time: '18:00', task: 'Treino de Força / Academia', completed: false },

  { id: 'rt-7', dayOfWeek: 2, time: '07:00', task: 'Acordar, luz solar e hidratação', completed: false },
  { id: 'rt-8', dayOfWeek: 2, time: '07:30', task: 'Meditação transcendental', completed: false },
  { id: 'rt-9', dayOfWeek: 2, time: '09:00', task: 'Deep Work - Projetos Principais', completed: false },
  { id: 'rt-10', dayOfWeek: 2, time: '18:00', task: 'Corrida ao ar livre', completed: false },

  { id: 'rt-11', dayOfWeek: 3, time: '07:00', task: 'Acordar e café da manhã leve', completed: false },
  { id: 'rt-12', dayOfWeek: 3, time: '07:30', task: 'Escrita livre / Diário matinal', completed: false },
  { id: 'rt-13', dayOfWeek: 3, time: '09:00', task: 'Reuniões de Alinhamento e Foco', completed: false },
  { id: 'rt-14', dayOfWeek: 3, time: '18:00', task: 'Treino de Força / Academia', completed: false },

  { id: 'rt-15', dayOfWeek: 4, time: '07:00', task: 'Acordar e Alongamento leve', completed: false },
  { id: 'rt-16', dayOfWeek: 4, time: '07:30', task: 'Revisão de anotações e metas', completed: false },
  { id: 'rt-17', dayOfWeek: 4, time: '09:00', task: 'Deep Work - Escrita e código', completed: false },
  { id: 'rt-18', dayOfWeek: 4, time: '18:00', task: 'Cardio de alta intensidade', completed: false },

  { id: 'rt-19', dayOfWeek: 5, time: '07:00', task: "Acordar, luz solar e copo d'água", completed: true },
  { id: 'rt-20', dayOfWeek: 5, time: '07:30', task: 'Visualização de objetivos', completed: true },
  { id: 'rt-21', dayOfWeek: 5, time: '09:00', task: 'Deep Work - Finalizar tarefas semanais', completed: false },
  { id: 'rt-22', dayOfWeek: 5, time: '15:00', task: 'Organização do Segundo Cérebro', completed: false },
  { id: 'rt-23', dayOfWeek: 5, time: '18:00', task: 'Treino de Força / Academia', completed: false },

  { id: 'rt-24', dayOfWeek: 6, time: '08:00', task: 'Acordar sem pressa', completed: false },
  { id: 'rt-25', dayOfWeek: 6, time: '09:00', task: 'Café da manhã especial', completed: false },
  { id: 'rt-26', dayOfWeek: 6, time: '10:00', task: 'Atividades de lazer e natureza', completed: false },
  { id: 'rt-27', dayOfWeek: 6, time: '16:00', task: 'Estudo pessoal livre', completed: false },

  { id: 'rt-28', dayOfWeek: 0, time: '08:30', task: 'Acordar e meditação', completed: false },
  { id: 'rt-29', dayOfWeek: 0, time: '10:00', task: 'Revisão Semanal MBCplanner', completed: false },
  { id: 'rt-30', dayOfWeek: 0, time: '16:00', task: 'Preparar marmitas e rotinas da semana', completed: false },
  { id: 'rt-31', dayOfWeek: 0, time: '21:00', task: 'Higiene do sono', completed: false }
];

export const getDemoCalendarNotes = (): any[] => {
  const today = new Date();
  const shift = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return d.toISOString().split('T')[0];
  };
  return [
    {
      id: 'cn-1',
      date: shift(0),
      title: 'Check-in Geral MBCplanner',
      content: 'Fazer check in geral e revisar as notas das metas de vida.'
    },
    {
      id: 'cn-2',
      date: shift(-2),
      title: 'Revisão de Finanças Mensais',
      content: 'Analisar as contas do início do mês, planejar investimentos e aportes na corretora.'
    },
    {
      id: 'cn-3',
      date: shift(-4),
      title: 'Início do Protocolo de Foco',
      content: 'Primeiro dia de restrição total de dopamina barata e foco máximo no trabalho.'
    },
    {
      id: 'cn-4',
      date: shift(1),
      title: 'Estudo de Arquitetura Limpa',
      content: 'Estudar os padrões de projeto de Software Architecture e implementar nas APIs.'
    }
  ];
};

export const DEMO_MONTHLY_REVIEWS: any[] = [
  {
    id: 'mr-1',
    year: 2026,
    month: 6,
    oneSentence: 'Um mês focado em construir as bases do meu novo projeto e melhorar a rotina.',
    memorableMoments: [
      'Consegui completar os 30 dias de desafio físico ininterrupto.',
      'Fechei o primeiro contrato de freela para criar a landing page.'
    ],
    learnings: [
      'A consistência supera a intensidade no longo prazo.',
      'Configurar rotas de backend com Node.js e Express não é tão complexo se planejado.'
    ],
    improvements: [
      'Melhorar o horário de acordar aos fins de semana.',
      'Manter a planilha de finanças sempre atualizada no dia do gasto.'
    ]
  }
];

export const DEMO_WEEKLY_REVIEWS: any[] = [
  {
    id: 'wr-2026-28',
    year: 2026,
    weekNumber: 28,
    oneSentence: 'Uma semana de grandes vitórias no desenvolvimento do app e consistência nos treinos.',
    memorableMoments: [
      'Integração bem-sucedida do banco de dados Firestore no MBCplanner.',
      'Consegui treinar 5 vezes na semana, mantendo a dieta alinhada.'
    ],
    learnings: [
      'Descanso adequado no meio da semana é fundamental para manter a produtividade alta na sexta.',
      'Técnica Pomodoro funciona muito bem para sessões de Deep Work.'
    ],
    improvements: [
      'Reduzir o tempo de tela após as 22h para melhorar o sono.',
      'Organizar as finanças logo na segunda-feira pela manhã.'
    ]
  }
];

export const DEMO_BOOKS: any[] = [
  {
    id: 'book-1',
    year: 2026,
    title: 'Hábitos Atômicos',
    author: 'James Clear',
    totalPages: 320,
    pagesRead: 140,
    status: 'lendo',
    rating: 4,
    review: 'Excelente livro sobre micro-hábitos e disciplina.',
    startDate: '2026-01-02',
    readingInterval: '02/01/2026 - Em andamento'
  },
  {
    id: 'book-2',
    year: 2026,
    title: 'O Homem Mais Rico da Babilônia',
    author: 'George S. Clason',
    totalPages: 160,
    pagesRead: 160,
    status: 'lido',
    rating: 5,
    review: 'Leitura obrigatória sobre finanças e poupança.',
    startDate: '2026-02-10',
    endDate: '2026-02-25',
    readingInterval: '10/02/2026 a 25/02/2026'
  },
  {
    id: 'book-3',
    year: 2026,
    title: 'A Única Coisa',
    author: 'Gary Keller',
    totalPages: 240,
    pagesRead: 0,
    status: 'quero_ler',
    rating: 0,
    review: '',
    readingInterval: 'A iniciar'
  }
];

export const DEMO_FUTURE_EVENTS: any[] = [
  { id: 'fe-1', name: 'Viagem de Férias (Gramado)', date: '2026-08-15', tags: ['Viagem'] },
  { id: 'fe-2', name: 'Exame de Certificação Cloud', date: '2026-09-10', tags: ['Estudos'] },
  { id: 'fe-3', name: 'Casamento Lucas & Mari', date: '2026-10-24', tags: ['Família'] }
];

export const DEMO_HABITS: any[] = [
  {
    id: 'hab-leitura-semanal',
    name: 'Leitura semanal',
    type: 'good',
    category: 'Leitura',
    frequency: 'Diário',
    history: {},
    createdAt: '2026-01-01'
  },
  {
    id: 'hab-leitura-biblia',
    name: 'Leitura da Bíblia',
    type: 'good',
    category: 'Espiritualidade',
    frequency: 'Diário',
    history: {},
    createdAt: '2026-01-01'
  },
  {
    id: 'hab-1',
    name: 'Caminhada matinal',
    type: 'good',
    category: 'Saúde',
    frequency: '3x na semana',
    history: { '2026-07-11': true, '2026-07-12': true, '2026-07-14': true },
    createdAt: '2026-07-01'
  },
  {
    id: 'hab-2',
    name: 'Academia',
    type: 'good',
    category: 'Exercício',
    frequency: 'Personalizado',
    history: { '2026-07-14': true },
    createdAt: '2026-07-01'
  },
  {
    id: 'hab-3',
    name: 'Resolver palavra cruzada',
    type: 'good',
    category: 'Estudo',
    frequency: 'Diário',
    history: { '2026-07-11': true, '2026-07-12': true, '2026-07-13': true, '2026-07-14': true, '2026-07-15': true },
    createdAt: '2026-07-01'
  },
  {
    id: 'hab-4',
    name: 'Comer doce após o almoço',
    type: 'bad',
    category: 'Saúde',
    frequency: 'Diário',
    history: { '2026-07-11': true, '2026-07-13': true },
    createdAt: '2026-07-01'
  },
  {
    id: 'hab-5',
    name: 'Dormir tarde',
    type: 'bad',
    category: 'Saúde',
    frequency: 'Diário',
    history: { '2026-07-12': true, '2026-07-14': true, '2026-07-15': true, '2026-07-16': true },
    createdAt: '2026-07-01'
  }
];

export const DEMO_DOCUMENTS: any[] = [
  { id: 'doc-1', name: 'contrato_freelance_desenvolvimento.pdf', category: 'Contratos', date: '2026-07-09', size: '1.2 MB' },
  { id: 'doc-2', name: 'comprovante_aluguel_julho.pdf', category: 'Financeiro', date: '2026-07-05', size: '340 KB' },
  { id: 'doc-3', name: 'plano_de_estudos_segundo_cerebro.pdf', category: 'Estudos', date: '2026-07-01', size: '2.1 MB' },
  { id: 'doc-4', name: 'certidao_quitacao_eleitoral.pdf', category: 'Pessoal', date: '2026-06-15', size: '150 KB' }
];

export const DEMO_NOTES: any[] = [
  {
    id: 'n-1',
    title: 'Metas MBCplanner 2026',
    content: 'Organização geral das metas do ano:\n1. Disciplina inabalável com Alfredo.\n2. Evitar os gatilhos do Beto.\n3. Registro diário financeiro.',
    tags: ['Metas', 'MBC'],
    updatedAt: '10/07/2026'
  },
  {
    id: 'n-2',
    title: 'Estudo de Finanças Pessoais',
    content: 'Anotações do livro "Pai Rico Pai Pobre" e estratégias de aportes mensais:\n- Pagar-se primeiro (guardar 20%).\n- Ativos vs Passivos.',
    tags: ['Estudos', 'Financeiro'],
    updatedAt: '09/07/2026'
  },
  {
    id: 'n-3',
    title: 'Protocolo de Alta Performance',
    content: 'Regras de ouro:\n- Sem celular na primeira hora do dia.\n- Banho frio matinal para foco imediato.\n- Bloqueio total de redes sociais de 09:00 às 17:00.\n- Revisão diária à noite com reflexão Alfredo vs Beto.',
    tags: ['Rotina', 'Foco'],
    updatedAt: '08/07/2026'
  }
];

export const DEMO_CUSTOM_CARDS: any[] = [
  { id: 'card-1', icon: 'Flame', emoji: 'Flame', title: 'PODER', imageUrl: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=600&auto=format&fit=crop' },
  { id: 'card-2', icon: 'Dumbbell', emoji: 'Dumbbell', title: 'FORCE', imageUrl: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?q=80&w=600&auto=format&fit=crop' },
  { id: 'card-3', icon: 'Mountain', emoji: 'Mountain', title: 'DISCIPLINE', imageUrl: 'https://images.unsplash.com/photo-1517838277536-f5f99be501cd?q=80&w=600&auto=format&fit=crop' },
  { id: 'card-4', icon: 'Brain', emoji: 'Brain', title: 'STRATEGY', imageUrl: 'https://images.unsplash.com/photo-1529699211952-734e80c4d42b?q=80&w=600&auto=format&fit=crop' },
  { id: 'card-5', icon: 'Feather', emoji: 'Feather', title: 'PEACE', imageUrl: 'https://images.unsplash.com/photo-1506126613408-eca07ce68773?q=80&w=600&auto=format&fit=crop' },
  { id: 'card-6', icon: 'TrendingUp', emoji: 'TrendingUp', title: 'Prosperidade', imageUrl: 'https://images.unsplash.com/photo-1618042164219-62c820f10723?q=80&w=600&auto=format&fit=crop' }
];

export const getDemoGridRoutine = (): Record<string, any> => {
  const grid: Record<string, any> = {};
  for (let d = 1; d <= 5; d++) {
    grid[`07:00-${d}`] = { text: 'Acordar+Café', color: 'teal', startTime: '07:00', endTime: '08:00' };
    grid[`08:00-${d}`] = { text: 'Deslocamento+Ler', color: 'red', startTime: '08:00', endTime: '09:00' };
    grid[`09:00-${d}`] = { text: 'Trabalho', color: 'plum', startTime: '09:00', endTime: '12:00' };
    grid[`12:00-${d}`] = { text: 'Almoço', color: 'brown', startTime: '12:00', endTime: '13:00' };
    grid[`13:00-${d}`] = { text: 'Trabalho', color: 'plum', startTime: '13:00', endTime: '18:00' };
    grid[`18:00-${d}`] = { text: 'Exercício', color: 'orange', startTime: '18:00', endTime: '19:00' };
    grid[`19:00-${d}`] = { text: 'Deslocamento+Ler', color: 'red', startTime: '19:00', endTime: '20:00' };
    grid[`20:00-${d}`] = { text: 'Freelance', color: 'gray', startTime: '20:00', endTime: '21:00' };
    grid[`21:00-${d}`] = { text: 'Diário', color: 'blue', startTime: '21:00', endTime: '22:00' };
    grid[`22:00-${d}`] = { text: 'Desligar telas', color: 'gray', startTime: '22:00', endTime: '23:00' };
    grid[`23:00-${d}`] = { text: 'Dormir', color: 'gray', startTime: '23:00', endTime: '24:00' };
  }
  return grid;
};

export const DEMO_BANK_ACCOUNTS: any[] = [
  { id: 'acc-1', name: 'Conta Corrente Itaú', bank: 'Itaú Unibanco', type: 'Conta Corrente', balance: 14250.80, color: '#ec4899', iconBg: 'bg-pink-500/10' },
  { id: 'acc-2', name: 'Reserva Nubank', bank: 'Nu Pagamentos', type: 'Conta de Rendimento', balance: 32400.00, color: '#8b5cf6', iconBg: 'bg-purple-500/10' },
  { id: 'acc-3', name: 'Conta Internacional Nomad', bank: 'Nomad Global', type: 'Dólar / Investimentos', balance: 5120.50, color: '#3b82f6', iconBg: 'bg-blue-500/10' },
  { id: 'acc-4', name: 'Carteira Mercado Pago', bank: 'Mercado Pago', type: 'Carteira Digital', balance: 1850.30, color: '#06b6d4', iconBg: 'bg-cyan-500/10' }
];

export const DEMO_CREDIT_CARDS: any[] = [
  { id: 'card-1', name: 'Itaú Personnalité Visa Infinite', bank: 'Itaú Unibanco', last4: '8842', brand: 'Visa', usedLimit: 4850.20, totalLimit: 35000.00, closingDay: 28, dueDay: 5, color: '#ec4899' },
  { id: 'card-2', name: 'Nubank Ultravioleta', bank: 'Nubank', last4: '4192', brand: 'Mastercard', usedLimit: 2150.90, totalLimit: 20000.00, closingDay: 15, dueDay: 22, color: '#8b5cf6' },
  { id: 'card-3', name: 'Inter Black Mastercard', bank: 'Banco Inter', last4: '1234', brand: 'Mastercard', usedLimit: 1200.00, totalLimit: 15000.00, closingDay: 5, dueDay: 12, color: '#d97706' }
];

export const DEMO_DEBT_ITEMS: any[] = [
  { id: 'debt-1', name: 'Financiamento Imobiliário', creditor: 'Caixa Econômica Federal', totalAmount: 185000, remainingAmount: 142000, monthlyPayment: 1850, interestRate: 0.75, dueDate: '2026-08-10', category: 'Imóvel', notes: 'Taxa TR + 8.5% a.a. Amortização SAC.' },
  { id: 'debt-2', name: 'Consórcio Automotivo', creditor: 'Porto Seguro', totalAmount: 45000, remainingAmount: 18200, monthlyPayment: 920, interestRate: 0.15, dueDate: '2026-08-15', category: 'Veículo', notes: 'Faltam 20 parcelas de 80.' },
  { id: 'debt-3', name: 'Empréstimo Pessoal', creditor: 'Banco Itaú', totalAmount: 15000, remainingAmount: 4800, monthlyPayment: 680, interestRate: 1.85, dueDate: '2026-08-20', category: 'Empréstimo', notes: 'Taxa pré-fixada. Quitar com amortização antecipada.' }
];

export const DEMO_BUDGET_LIMITS: any[] = [
  { id: 'b-1', category: 'Moradia', amount: 3500, startYear: 2026, startMonth: 0, isRecurring: true, recurringType: 'always' },
  { id: 'b-2', category: 'Alimentação', amount: 2200, startYear: 2026, startMonth: 0, isRecurring: true, recurringType: 'always' },
  { id: 'b-3', category: 'Transporte', amount: 1200, startYear: 2026, startMonth: 0, isRecurring: true, recurringType: 'always' },
  { id: 'b-4', category: 'Lazer & Estilo de Vida', amount: 1500, startYear: 2026, startMonth: 0, isRecurring: true, recurringType: 'always' },
  { id: 'b-5', category: 'Saúde & Bem-estar', amount: 800, startYear: 2026, startMonth: 0, isRecurring: true, recurringType: 'always' },
  { id: 'b-6', category: 'Outros', amount: 500, startYear: 2026, startMonth: 0, isRecurring: true, recurringType: 'always' }
];

export const DEMO_INVESTMENT_TRANSACTIONS: any[] = [
  { id: 'it-1', date: '2026-01-10', type: 'deposit', assetTicker: 'CDB', amount: 5000, totalValue: 5000, notes: 'Aporte inicial Tesouro/CDB' },
  { id: 'it-2', date: '2026-02-05', type: 'deposit', assetTicker: 'IVVB11', amount: 3000, totalValue: 3000, notes: 'Aporte mensal S&P 500' },
  { id: 'it-3', date: '2026-03-12', type: 'yield', assetTicker: 'HGLG11', amount: 180, totalValue: 180, notes: 'Dividendos recebidos FIIs' }
];
